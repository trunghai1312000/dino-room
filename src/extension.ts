import * as vscode from 'vscode';
import { Controller } from './host/controller';
import { TELEGRAM_FEATURE } from './host/telegram/feature';

let controller: Controller | undefined;

export function activate(context: vscode.ExtensionContext): void {
  const log = vscode.window.createOutputChannel('DinoRoom', { log: true });
  controller = new Controller(context, log);
  const c = controller;

  context.subscriptions.push(
    log,
    c,
    vscode.window.registerWebviewViewProvider(
      'dinoroom.chat',
      {
        resolveWebviewView(view) {
          const detach = c.attach(view.webview);
          view.onDidDispose(() => detach.dispose());
        },
      },
      { webviewOptions: { retainContextWhenHidden: true } },
    ),
    vscode.commands.registerCommand('dinoroom.newChat', () => c.newChat()),
    vscode.commands.registerCommand('dinoroom.openInEditor', () => c.openInEditor()),
    vscode.commands.registerCommand('dinoroom.refreshAgents', () => c.refreshAgents().then(() => c.refreshLimits(undefined, true))),
    vscode.commands.registerCommand('dinoroom.showLog', () => log.show()),
    ...(TELEGRAM_FEATURE
      ? [
          vscode.commands.registerCommand('dinoroom.telegram.connect', () => c.telegram.connect()),
          vscode.commands.registerCommand('dinoroom.telegram.disconnect', () => c.telegram.disconnect()),
        ]
      : []),
  );

  void c.init();
}

// The controller is in context.subscriptions, so VS Code disposes it (and stops running agents).
export function deactivate(): void {
  controller = undefined;
}
