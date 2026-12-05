import * as vscode from 'vscode';
import { Number_hover_manager } from '../../src/teroshdl/features/number_hover';

jest.mock('vscode', () => ({
    languages: { registerHoverProvider: jest.fn() },
    MarkdownString: class {
        value = '';
        appendMarkdown(value: string) { this.value += value; }
        appendText(value: string) { this.value += value; }
    },
    Range: jest.fn(),
    Hover: class {
        constructor(public contents: unknown, public range: unknown) { }
    }
}), { virtual: true });
jest.mock('../../src/teroshdl/features/utils/utils', () => ({
    VERILOG_SELECTOR: 'verilog', VHDL_SELECTOR: 'vhdl'
}));

it('aligns the four bases, groups bits and combines matching decimal values', () => {
    new Number_hover_manager({ subscriptions: [] } as unknown as vscode.ExtensionContext);
    const registrations = (vscode.languages.registerHoverProvider as jest.Mock).mock.calls;
    const provider = registrations.find(([selector]) => selector === 'verilog')[1];
    const text = "8'h01, 8'sd255, 123, 5'h11";
    const document = { lineAt: () => ({ text }) };

    const equal = provider.provideHover(document, { line: 0, character: 0 });
    expect(equal.contents.value).toContain('**8-bit · unsigned literal**');
    expect(equal.contents.value).toContain('| Binary | `0b0000_0001` |');
    expect(equal.contents.value).toContain('| Decimal | `1` · signed and unsigned |');
    expect(equal.contents.value).not.toContain('Decimal (signed)');

    const signed = provider.provideHover(document, { line: 0, character: 10 });
    expect(signed.contents.value).toContain('**8-bit · signed literal**');
    expect(signed.contents.value).toContain('| Binary | `0b1111_1111` |');
    expect(signed.contents.value).toContain('| Octal | `0o377` |');
    expect(signed.contents.value).toContain('| Decimal (unsigned) | `255` |\n| Decimal (signed) | `-1` |');
    expect(signed.contents.value).toContain('| Hexadecimal | `0xFF` |');
    expect(vscode.Range).toHaveBeenLastCalledWith(0, 7, 0, 14);

    const decimal = provider.provideHover(document, { line: 0, character: text.indexOf('123') });
    expect(decimal.contents.value).toContain('| Binary | `0b0000_0000_0000_0000_0000_0000_0111_1011` |');
    expect(decimal.contents.value).toContain('| Octal | `0o173` |');
    expect(decimal.contents.value).toContain('| Decimal | `123` · signed and unsigned |');
    expect(decimal.contents.value).toContain('| Hexadecimal | `0x7B` |');

    const fiveBits = provider.provideHover(document, { line: 0, character: text.indexOf("5'h11") });
    expect(fiveBits.contents.value).toContain('| Binary | `0b1_0001` |');
    const wide = provider.provideHover({ lineAt: () => ({ text: "512'b1" }) }, { line: 0, character: 0 });
    expect(wide.contents.value).toContain('… marks omitted digits');
    expect(wide.contents.value).not.toMatch(/0b[01_]{512}/);
});
