import { randomUUID } from 'node:crypto';
import * as vscode from 'vscode';
import type { Conversation, ImageAttachment, ImageMime, ImageUpload } from '../core/types';

interface IndexEntry {
  id: string;
  title: string;
  updatedAt: number;
}

const INDEX_KEY = 'dinoroom.conversations';
const LAST_KEY = 'dinoroom.lastConversation';
const MAX_HISTORY = 100;

export const ALLOWED_IMAGE_MIMES: Record<ImageMime, string> = {
  'image/png': '.png',
  'image/jpeg': '.jpg',
  'image/webp': '.webp',
  'image/gif': '.gif',
};
export const MAX_IMAGES_PER_MESSAGE = 4;
export const MAX_IMAGE_BYTES = 8 * 1024 * 1024;

function sanitizeName(raw: string, ext: string): string {
  const base = raw.replace(/[\\/]/g, '_').replace(/[\u0000-\u001f\u007f]/g, '').trim();
  return base ? base.slice(0, 120) : `image${ext}`;
}

/** Conversations as JSON files in the workspace storage; attachments sit under attachments/<convId>/. */
export class ConversationStore {
  constructor(private readonly context: vscode.ExtensionContext) {}

  private get storageRoot(): vscode.Uri {
    return this.context.storageUri ?? this.context.globalStorageUri;
  }

  private get dir(): vscode.Uri {
    return vscode.Uri.joinPath(this.storageRoot, 'conversations');
  }

  get attachmentsRoot(): vscode.Uri {
    return vscode.Uri.joinPath(this.storageRoot, 'attachments');
  }

  list(): IndexEntry[] {
    return this.context.workspaceState.get<IndexEntry[]>(INDEX_KEY, []);
  }

  lastId(): string | undefined {
    return this.context.workspaceState.get<string>(LAST_KEY);
  }

  async saveImages(convId: string, uploads: ImageUpload[]): Promise<ImageAttachment[]> {
    const out: ImageAttachment[] = [];
    const targetDir = vscode.Uri.joinPath(this.attachmentsRoot, convId);
    for (const u of uploads) {
      if (out.length >= MAX_IMAGES_PER_MESSAGE) break;
      const ext = ALLOWED_IMAGE_MIMES[u.mime as ImageMime];
      if (!ext || typeof u.data !== 'string' || !u.data) continue;
      const bytes = Buffer.from(u.data, 'base64');
      if (!bytes.length || bytes.length > MAX_IMAGE_BYTES) continue;
      const id = randomUUID();
      const fileUri = vscode.Uri.joinPath(targetDir, `${id}${ext}`);
      await vscode.workspace.fs.createDirectory(targetDir);
      await vscode.workspace.fs.writeFile(fileUri, bytes);
      out.push({
        id,
        name: sanitizeName(u.name || '', ext),
        mime: u.mime,
        path: fileUri.fsPath,
      });
    }
    return out;
  }

  async load(id: string): Promise<Conversation | undefined> {
    try {
      const bytes = await vscode.workspace.fs.readFile(vscode.Uri.joinPath(this.dir, `${id}.json`));
      return JSON.parse(Buffer.from(bytes).toString('utf8')) as Conversation;
    } catch {
      return undefined;
    }
  }

  async save(conv: Conversation): Promise<void> {
    if (!conv.messages.length) return;
    await vscode.workspace.fs.createDirectory(this.dir);
    // Strip ephemeral per-webview preview URIs before persisting to disk.
    const clean: Conversation = {
      ...conv,
      messages: conv.messages.map((m) =>
        m.images?.length ? { ...m, images: m.images.map(({ previewUri: _p, ...rest }) => rest) } : m,
      ),
    };
    await vscode.workspace.fs.writeFile(vscode.Uri.joinPath(this.dir, `${conv.id}.json`), Buffer.from(JSON.stringify(clean)));
    const entries = this.list().filter((e) => e.id !== conv.id);
    entries.unshift({ id: conv.id, title: conv.title, updatedAt: conv.updatedAt });
    entries.sort((a, b) => b.updatedAt - a.updatedAt);
    const dropped = entries.splice(MAX_HISTORY);
    await this.context.workspaceState.update(INDEX_KEY, entries);
    await this.context.workspaceState.update(LAST_KEY, conv.id);
    for (const e of dropped) await this.remove(e.id, false);
  }

  async setLast(id: string | undefined): Promise<void> {
    await this.context.workspaceState.update(LAST_KEY, id);
  }

  async remove(id: string, updateIndex = true): Promise<void> {
    await vscode.workspace.fs.delete(vscode.Uri.joinPath(this.dir, `${id}.json`)).then(undefined, () => {});
    await vscode.workspace.fs.delete(vscode.Uri.joinPath(this.attachmentsRoot, id), { recursive: true }).then(undefined, () => {});
    if (updateIndex) {
      await this.context.workspaceState.update(
        INDEX_KEY,
        this.list().filter((e) => e.id !== id),
      );
    }
  }
}
