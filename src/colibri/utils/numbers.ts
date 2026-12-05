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

import { LANGUAGE } from "../common/general";

export type result_t = {
    signed_n: number;
    unsigned_n: number;
    is_multi: boolean;
    is_ok: boolean;
}

export function vhdlHover(leading_text: string): result_t {
    const result: result_t = {
        signed_n: 0,
        unsigned_n: 0,
        is_multi: false,
        is_ok: false
    };
    leading_text = leading_text.toLowerCase();
    // Hexadecimal
    if (/x"[0-9a-fA-F_]+"/g.test(leading_text)) {
        const regex = /x"([0-9a-fA-F_]+)"/g;
        const number = regex.exec(leading_text.replace(/_/g, ''));
        if (number === null || number[1] === null) {
            return result;
        }
        const x = parseInt(number[1], 16);
        const x1 = eval_signed_hex(number[1], x);
        if (x === x1) {
            result.unsigned_n = x;
            result.is_ok = true;
        } else {
            result.unsigned_n = x;
            result.signed_n = x1;
            result.is_ok = true;
            result.is_multi = true;
        }
        return result;
    }
    // Octal
    else if (/o"[0-7_]+"/g.test(leading_text)) {
        const regex = /([0-7_]+)"/g;
        const number = regex.exec(leading_text.replace(/_/g, ''));
        if (number === null || number[1] === null) {
            return result;
        }
        const x = parseInt(number[1], 8);
        const x1 = eval_signed_oct(number[1], x);
        if (x === x1) {
            result.unsigned_n = x;
            result.is_ok = true;
        } else {
            result.unsigned_n = x;
            result.signed_n = x1;
            result.is_ok = true;
            result.is_multi = true;
        }
    }
    // Binary
    else if (/[0-1_]+"/g.test(leading_text)) {
        const regex = /([0-1_]+)"/g;
        const number = regex.exec(leading_text.replace(/_/g, ''));
        if (number === null || number[1] === null) {
            return result;
        }
        const x = parseInt(number[0], 2);
        const x1 = eval_signed_bin(number[0], x);
        if (x === x1) {
            result.unsigned_n = x;
            result.is_ok = true;
        } else {
            result.unsigned_n = x;
            result.signed_n = x1;
            result.is_ok = true;
            result.is_multi = true;
        }
    }
    return result;
}

export type VerilogNumber =
    | { kind: 'integer'; width: number; explicitWidth: boolean; isSigned: boolean; unsigned: bigint; signed: bigint }
    | { kind: 'fill'; bit: string }
    | { kind: 'unknown' };

const bases = { b: ['0b', /^[01xz?][01xz?_]*$/], o: ['0o', /^[0-7xz?][0-7xz?_]*$/],
    d: ['', /^(?:[0-9][0-9_]*|[xz?]_*)$/], h: ['0x', /^[0-9a-fxz?][0-9a-fxz?_]*$/] } as const;

// Match complete numeric candidates, along with tokens that could contain numeric text.
const verilogTokens = new RegExp([
    /\/\/.*|\/\*.*?(?:\*\/|$)/.source,
    /"(?:\\.|[^"\\])*(?:"|$)|\\\S+/.source,
    /`?[a-z_$][\w$]*/.source,
    /(?:[0-9][0-9_]*[ \t]*)?'(?:s?[bodh][ \t]*[\w$?]+|[01xz](?![\w$]))/.source,
    /[0-9][0-9_]*(?:\.[0-9][0-9_]*)?(?:e[+-]?[0-9][0-9_]*)?[\w$]*/.source
].join('|'), 'gi');

export function verilogNumberAt(line: string, column: number):
    { start: number; end: number; literal: string; value: VerilogNumber } | undefined {
    for (const match of line.matchAll(verilogTokens)) {
        const start = match.index;
        if (start > column) { return; }
        const literal = match[0];
        const end = start + literal.length;
        if (column >= end) { continue; }
        const value = parseVerilogNumber(literal);
        return value && { start, end, literal, value };
    }
}

export function parseVerilogNumber(literal: string): VerilogNumber | undefined {
    const text = literal.toLowerCase();
    if (/^'[01xz]$/.test(text)) { return { kind: 'fill', bit: text[1] }; }

    const based = /^(?:([1-9][0-9_]*)[ \t]*)?'(s?)([bodh])[ \t]*([\w?]+)$/.exec(text);
    const plainDecimal = /^[0-9][0-9_]*$/.test(text);
    if (!based && !plainDecimal) { return; }

    const explicitWidth = !!based?.[1];
    const widthLimit = 65536;
    const writtenWidth = explicitWidth ? Number(based[1].replace(/_/g, '')) : 0;
    if (writtenWidth > widthLimit) { return; }

    const [prefix, validDigits] = bases[based?.[3] ?? 'd'];
    const digits = based?.[4] ?? text;
    if (!validDigits.test(digits)) { return; }
    if (/[xz?]/.test(digits)) { return { kind: 'unknown' }; }

    const clean = digits.replace(/_/g, '').replace(/^0+(?=.)/, '');
    if (clean.length > widthLimit) { return; }
    const integer = BigInt(prefix + clean);
    const isSigned = plainDecimal || based[2] === 's';
    const width = explicitWidth ? writtenWidth : Math.max(32, integer.toString(2).length + Number(plainDecimal));
    if (width > widthLimit) { return; }

    return {
        kind: 'integer', width, explicitWidth, isSigned,
        unsigned: BigInt.asUintN(width, integer),
        signed: BigInt.asIntN(width, integer)
    };
}

function normalize(txt: string): string {
    return txt.replace(/"/g, '').replace(/'/g, '');
}

function eval_signed_hex(number_s: string, int_number: number): number {
    number_s = normalize(number_s);
    const pow_hex = Math.pow(16, number_s.length);
    let x1 = int_number;
    if (int_number >= pow_hex >> 1) {
        x1 = int_number - pow_hex;
    }
    return x1;
}

function eval_signed_bin(number_s: string, int_number: number): number {
    number_s = normalize(number_s);
    const pow_bin = 1 << number_s.length;
    let x1 = int_number;
    if (number_s[0] === '1') {
        x1 = int_number - pow_bin;
    }
    return x1;
}

function eval_signed_oct(_number_s: string, int_number: number): number {
    return eval_signed_hex(int_number.toString(16), int_number);
    // const pow_oct = Math.pow(8, number_s.length);
    // let x1 = int_number;
    // if (int_number >= pow_oct >> 1) {
    //     x1 = int_number - pow_oct;
    // }
    // return x1;
}