import * as vscode from 'vscode';
import { LANGUAGE } from '../../src/colibri/common/general';
import { Linter } from '../../src/colibri/linter/linter';
import { LINTER_ERROR_SEVERITY } from '../../src/colibri/linter/common';
import { getConfig, get_document_lang } from '../../src/teroshdl/features/utils/utils';
import { Linter_manager } from '../../src/teroshdl/features/linter';

jest.mock('vscode', () => ({
    commands: { registerCommand: jest.fn() },
    languages: { createDiagnosticCollection: jest.fn() },
    workspace: {
        textDocuments: [],
        onDidOpenTextDocument: jest.fn(),
        onDidChangeTextDocument: jest.fn(),
        onDidSaveTextDocument: jest.fn(),
        onDidCloseTextDocument: jest.fn()
    },
    window: { showWarningMessage: jest.fn() },
    DiagnosticSeverity: { Error: 0 },
    Range: jest.fn()
}), { virtual: true });
jest.mock('../../src/colibri/linter/linter');
jest.mock('../../src/teroshdl/features/utils/utils', () => ({
    getConfig: jest.fn(),
    get_document_lang: jest.fn()
}));

describe('Linter settings', () => {
    it('skips disabled checks and discards results from tools that were running when settings changed', async () => {
        const config = {
            linter: {
                general: { linter_vhdl: 'none', linter_verilog: 'icarus', lstyle_vhdl: 'disabled', lstyle_verilog: 'disabled' },
                icarus: { arguments: '' }
            },
            tools: { icarus: { installation_path: '' } }
        };
        (getConfig as jest.Mock).mockReturnValue(config);
        (get_document_lang as jest.Mock).mockReturnValue(LANGUAGE.SYSTEMVERILOG);
        (vscode.languages.createDiagnosticCollection as jest.Mock)
            .mockImplementation(() => ({ set: jest.fn(), delete: jest.fn() }));
        const check = jest.fn().mockResolvedValue({ successfulConfig: true });
        let finishLint: (errors: unknown[]) => void;
        const lintFromCode = jest.fn().mockImplementation(() => new Promise(resolve => { finishLint = resolve; }));
        const lintFromFile = jest.fn();
        (Linter as jest.Mock).mockImplementation(() => ({
            checkLinterConfiguration: check, lint_from_file: lintFromFile, lint_from_code: lintFromCode
        }));
        const refreshServerDiagnostics = jest.fn();
        new Linter_manager({ subscriptions: [] } as unknown as vscode.ExtensionContext, undefined, refreshServerDiagnostics);
        const diagnosticCollection = (vscode.languages.createDiagnosticCollection as jest.Mock).mock.results[1].value;
        const commands = new Map((vscode.commands.registerCommand as jest.Mock).mock.calls.map(
            ([name, handler]) => [name, handler] as [string, () => Promise<void>]));
        const document = {
            uri: { fsPath: '/project/top.sv' }, version: 1, isDirty: true, getText: () => 'module top; endmodule'
        };
        (vscode.workspace.textDocuments as unknown[]).push(document);
        try {
            const activeLint = commands.get('zhdl.linter.refresh')();
            await Promise.resolve();
            await Promise.resolve();
            expect(check).toHaveBeenCalledTimes(1);
            expect(check).toHaveBeenCalledWith('icarus', '');
            expect(lintFromCode).toHaveBeenCalledWith('icarus', document.getText(), expect.anything(), document.uri.fsPath);

            config.linter.general.linter_verilog = 'disabled';
            await commands.get('zhdl.config.change_config')();
            await commands.get('zhdl.linter.refresh')();
            expect(refreshServerDiagnostics).toHaveBeenCalledTimes(1);
            expect(diagnosticCollection.delete).toHaveBeenCalledWith(document.uri);
            expect(check).toHaveBeenCalledTimes(1);
            expect(lintFromCode).toHaveBeenCalledTimes(1);
            expect(lintFromFile).not.toHaveBeenCalled();
            expect(vscode.window.showWarningMessage).not.toHaveBeenCalled();

            finishLint([{ location: { position: [0, 0] }, description: 'stale', severity: LINTER_ERROR_SEVERITY.ERROR }]);
            await activeLint;
            expect(diagnosticCollection.set).not.toHaveBeenCalled();
        } finally {
            (vscode.workspace.textDocuments as unknown[]).pop();
        }
    });
});
