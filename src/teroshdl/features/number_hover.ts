// Copyright 2023
// Carlos Alberto Ruiz Naranjo [carlosruiznaranjo@gmail.com]
// Ismael Perez Rojo [ismaelprojo@gmail.com]
//
// This file is part of TerosHDL
//
// Colibri is free software: you can redistribute it and/or modify
// it under the terms of the GNU General Public License as published by
// the Free Software Foundation, either version 3 of the License, or
// (at your option) any later version.
//
// Colibri is distributed in the hope that it will be useful,
// but WITHOUT ANY WARRANTY; without even the implied warranty of
// MERCHANTABILITY or FITNESS FOR A PARTICULAR PURPOSE.  See the
// GNU General Public License for more details.
//
// You should have received a copy of the GNU General Public License
// along with TerosHDL.  If not, see <https://www.gnu.org/licenses/>.

import * as vscode from 'vscode';
import * as utils from './utils/utils';
import { verilogNumberAt, vhdlHover } from 'colibri/utils/numbers';

export class Number_hover_manager {

    ////////////////////////////////////////////////////////////////////////////////////////////////////////////////////
    // Constructor
    ////////////////////////////////////////////////////////////////////////////////////////////////////////////////////
    constructor(context: vscode.ExtensionContext) {
        // VHDL
        let hover_numbers_vhdl = vscode.languages.registerHoverProvider(utils.VHDL_SELECTOR, {
            provideHover(document, position) {
                return hoverVhdl(document, position);
            }
        });
        // Verilog/SV
        let hover_numbers_verilog = vscode.languages.registerHoverProvider(utils.VERILOG_SELECTOR, {
            provideHover(document, position) {
                return hoverVerilog(document, position);
            }
        });
        context.subscriptions.push(hover_numbers_vhdl);
        context.subscriptions.push(hover_numbers_verilog);
    }
}

function hoverVhdl(document: vscode.TextDocument, position: vscode.Position) {
    const wordRange = document.getWordRangeAtPosition(position, /\w[-\w\.\"]*/g);
    if (wordRange) {
        const leadingText = document.getText(wordRange);
        const result = vhdlHover(leadingText);
        if (result.is_ok === false){
            return;
        }

        const content = new vscode.MarkdownString();
        content.supportHtml = true;
        content.isTrusted = true;
        content.appendMarkdown(`Number conversion of **${leadingText.replace(/"/g, "")}**:<br>`);

        if (result.is_multi === false) {
            content.appendMarkdown(`- <span style="color:#569cd6;">Unsigned</span> &nbsp;<span style="color:#b5cea8;">${result.unsigned_n}</span>`);
        } else {
            content.appendMarkdown(`- <span style="color:#569cd6;">Unsigned</span> &nbsp;<span style="color:#b5cea8;">${result.unsigned_n}</span><br>`);
            content.appendMarkdown(`- <span style="color:#569cd6;">Signed&nbsp;&nbsp;&nbsp;&nbsp;</span> &nbsp;<span style="color:#b5cea8;">${result.signed_n}</span>`);
        }

        return new vscode.Hover(content);
    }
}

function hoverVerilog(document: vscode.TextDocument, position: vscode.Position): vscode.Hover | undefined {
    const match = verilogNumberAt(document.lineAt(position.line).text, position.character);
    if (!match) { return; }

    const { value, literal, start, end } = match;
    const content = new vscode.MarkdownString();
    let shortened = false;
    const code = (text: string) => {
        if (text.length > 160) {
            shortened = true;
            return `\`${text.slice(0, 75)}…${text.slice(-75)}\``;
        }
        return `\`${text}\``;
    };
    content.appendMarkdown(`${code(literal)}\n\n`);
    if (value.kind === 'fill') {
        content.appendText(`Fills all bits with ${value.bit.toUpperCase()}. Width depends on context.`);
    } else if (value.kind === 'unknown') {
        content.appendText('Contains X or Z digits. A decimal conversion requires known bits.');
    } else {
        const width = value.explicitWidth ? `${value.width}-bit` : `Unsized (${value.width}-bit view)`;
        const signedness = value.isSigned ? 'signed' : 'unsigned';
        content.appendMarkdown(`**${width} · ${signedness} literal**\n\n`);

        const bits = value.unsigned.toString(2).padStart(value.width, '0');
        const firstGroupLength = bits.length % 4;
        const groups: string[] = bits.slice(firstGroupLength).match(/.{4}/g) ?? [];
        if (firstGroupLength) { groups.unshift(bits.slice(0, firstGroupLength)); }
        const decimal = value.signed === value.unsigned
            ? [`| Decimal | ${code(value.unsigned.toString())} · signed and unsigned |`]
            : [
                `| Decimal (unsigned) | ${code(value.unsigned.toString())} |`,
                `| Decimal (signed) | ${code(value.signed.toString())} |`
            ];
        content.appendMarkdown([
            '| Base | Value |',
            '| --- | --- |',
            ...decimal,
            `| Hexadecimal | ${code('0x' + value.unsigned.toString(16).toUpperCase())} |`,
            `| Octal | ${code('0o' + value.unsigned.toString(8))} |`,
            `| Binary | ${code('0b' + groups.join('_'))} |`
        ].join('\n'));
    }
    if (shortened) { content.appendMarkdown('\n\n*… marks omitted digits in long values.*'); }
    const range = new vscode.Range(position.line, start, position.line, end);
    return new vscode.Hover(content, range);
}
