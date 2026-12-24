'use strict';
const { inspectMetadata, renderSummary } = require('./inspector.cjs');

function activateWithApi(vscode, context) {
  let channel;
  const subscription = vscode.commands.registerCommand('keel.inspectMetadata', async () => {
    try {
      // No workspace discovery, scanning, auto-activation, or settings read.
      const choice = await vscode.window.showOpenDialog({
        canSelectFiles: false, canSelectFolders: true, canSelectMany: false,
        openLabel: 'Inspect local .keel directory'
      });
      if (!choice || choice.length === 0) return;
      if (choice.length !== 1 || choice[0].scheme !== 'file') {
        await vscode.window.showWarningMessage('Keel only inspects one explicitly selected local .keel directory.');
        return;
      }
      const summary = await inspectMetadata(choice[0].fsPath);
      if (!channel) {
        channel = vscode.window.createOutputChannel('Keel Metadata');
        context.subscriptions.push(channel);
      } else {
        channel.clear();
      }
      channel.appendLine(renderSummary(summary));
      channel.show(true);
    } catch (_) {
      // Never echo paths, parse fragments, stack traces, or user files.
      await vscode.window.showErrorMessage('Keel could not inspect this selection. Check that it is a local .keel directory with bounded ordinary JSON-compatible YAML files and the supported metadata schema.');
    }
  });
  context.subscriptions.push(subscription);
}

function activate(context) {
  activateWithApi(require('vscode'), context);
}
function deactivate() {}
module.exports = { activate, deactivate, activateWithApi };
