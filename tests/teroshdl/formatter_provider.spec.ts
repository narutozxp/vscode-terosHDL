import * as vscode from 'vscode';
import { e_formatter_general_formatter_verilog } from '../../src/colibri/config/config_declaration';
import { Formatter } from '../../src/colibri/formatter/formatter';
import { getConfig } from '../../src/teroshdl/features/utils/utils';
import { Formatter_manager } from '../../src/teroshdl/features/formatter';

jest.mock('vscode', () => ({
    languages: {
        registerDocumentFormattingEditProvider: jest.fn(),
        registerDocumentRangeFormattingEditProvider: jest.fn()
    },
    commands: { registerCommand: jest.fn() },
    Range: jest.fn(),
    TextEdit: { replace: jest.fn((range, text) => ({ range, text })) }
}), { virtual: true });
jest.mock('../../src/colibri/formatter/formatter');
jest.mock('../../src/teroshdl/features/utils/utils', () => ({ getConfig: jest.fn() }));
jest.mock('../../src/teroshdl/logger', () => ({ globalLogger: { info: jest.fn() } }));

it('routes whole document and selection formatting through the configured ZHDL backend', async () => {
    const choice = e_formatter_general_formatter_verilog;
    const config = {
        formatter: { general: { formatter_verilog: choice.istyle }, istyle: {}, verible: { format_args: '--flag' } },
        tools: { verible: { installation_path: '/tools/verible' } },
        general: { general: { pypath: 'python3' } }
    };
    (getConfig as jest.Mock).mockReturnValue(config);
    const format = jest.fn().mockResolvedValue({ successful: true, code_formatted: 'formatted' });
    (Formatter as jest.Mock).mockImplementation(() => ({ format_from_code: format }));
    const context = { subscriptions: [] } as unknown as vscode.ExtensionContext;
    new Formatter_manager(context, undefined);

    const documentRegistration = vscode.languages.registerDocumentFormattingEditProvider as jest.Mock;
    const rangeRegistration = vscode.languages.registerDocumentRangeFormattingEditProvider as jest.Mock;
    expect(documentRegistration).toHaveBeenCalledTimes(1);
    expect(rangeRegistration).toHaveBeenCalledTimes(1);
    const documentProvider = documentRegistration.mock.lastCall[1];
    const rangeProvider = rangeRegistration.mock.lastCall[1];
    const selection = {};
    const document = {
        languageId: 'systemverilog', lineCount: 1, version: 1,
        lineAt: () => ({ text: 'entire source' }),
        getText: range => range === selection ? 'selected text' : 'entire source'
    };
    const token = { isCancellationRequested: false };
    await documentProvider.provideDocumentFormattingEdits(document, {}, token);
    expect(format).toHaveBeenLastCalledWith(choice.istyle, 'entire source', config.formatter.istyle, 'python3');

    config.formatter.general.formatter_verilog = choice.verible;
    const edits = await rangeProvider.provideDocumentRangeFormattingEdits(document, selection, {}, token);
    expect(format).toHaveBeenLastCalledWith(choice.verible, 'selected text',
        { format_args: '--flag', path: '/tools/verible' }, 'python3');
    expect(edits).toEqual([{ range: selection, text: 'formatted' }]);
});
