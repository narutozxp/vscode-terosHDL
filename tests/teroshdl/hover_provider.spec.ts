import { TextDocument } from 'vscode';
import HoverProvider from '../../src/teroshdl/features/language_provider/ctags/providers/HoverProvider';
import { CtagsManager } from '../../src/teroshdl/features/language_provider/ctags/ctags';
import { Logger } from '../../src/teroshdl/features/language_provider/ctags/Logger';
import { GlobalConfigManager } from '../../src/colibri/config/config_manager';

jest.mock('vscode', () => ({
    Position: class { constructor(public line: number, public character: number) {} },
    Range: class { constructor(public start?: any, public end?: any) {} },
    MarkdownString: class {
        value = '';
        appendCodeblock(code: string) { this.value = code; }
    },
    Hover: class { constructor(public contents: { value: string }) {} }
}), { virtual: true });
jest.mock('../../src/teroshdl/features/language_provider/ctags/ctags', () => ({
    CtagsManager: { ctags: {} }
}));
jest.mock('../../src/teroshdl/features/language_provider/ctags/Logger', () => ({ Log_Severity: {} }));

describe('Ctags hover fallback', () => {
    beforeEach(() => GlobalConfigManager.newInstance(''));
    it('matches equivalent URI values and displays the declaration of a saved symbol', async () => {
        const wordRange = { isEmpty: false };
        const uri = { toString: () => 'file:///project/example.v' };
        CtagsManager.ctags = {
            doc: { uri: { toString: () => uri.toString() } },
            symbols: [{ name: 'signal', startPosition: { line: 1 } }]
        } as unknown as typeof CtagsManager.ctags;
        const document = {
            uri, languageId: 'verilog', getWordRangeAtPosition: () => wordRange,
            getText: (range: unknown) => range === wordRange ? 'signal' : 'reg signal;'
        } as unknown as TextDocument;
        const provider = new HoverProvider({ log: jest.fn() } as unknown as Logger);
        const hover = await provider.provideHover(document, undefined, undefined);
        expect(hover).toBeDefined();
        expect((hover.contents as unknown as { value: string }).value).toBe('reg signal;');
    });

    it('returns no hover when the cursor is outside a word', () => {
        const document = {
            getWordRangeAtPosition: () => undefined, getText: jest.fn()
        } as unknown as TextDocument;
        const provider = new HoverProvider({ log: jest.fn() } as unknown as Logger);
        expect(provider.provideHover(document, undefined, undefined)).toBeUndefined();
        expect(document.getText).not.toHaveBeenCalled();
    });

    it('uses the live buffer without starting the saved ctags path when enabled', async () => {
        const config = GlobalConfigManager.getInstance().get_config();
        config.general.general.live_parsing = true;
        GlobalConfigManager.getInstance().set_config(config);
        const wordRange = { isEmpty: false };
        const source = 'module top; wire signal; endmodule';
        const document: any = {
            uri: { scheme: 'file', fsPath: '/project/live.sv', toString: () => 'file:///project/live.sv' },
            languageId: 'systemverilog', version: 1,
            getWordRangeAtPosition: () => wordRange,
            getText: (range: any) => range === wordRange ? 'signal' : source,
            offsetAt: () => source.indexOf('signal')
        };
        const symbol = { name: 'signal', type: 'net', parentScope: 'top',
            startPosition: { line: 0, character: 17 }, endPosition: { line: 0, character: 23 } };
        const cache: any = {
            getBuffer: jest.fn(async () => ({ symbols: [symbol] })),
            get: jest.fn(() => { throw new Error('ctags should not run'); })
        };
        const provider = new HoverProvider({ log: jest.fn() } as unknown as Logger, cache);
        expect(await provider.provideHover(document, undefined, undefined)).toBeDefined();
        expect(cache.getBuffer).toHaveBeenCalledWith(document);
        expect(cache.get).not.toHaveBeenCalled();
    });
});
