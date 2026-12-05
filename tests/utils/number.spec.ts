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

import { parseVerilogNumber, verilogNumberAt, vhdlHover } from "../../src/colibri/utils/numbers";
import { deepEqual } from "assert";

// https://www.rapidtables.com/convert/number/hex-to-decimal.html

describe('Check hover VHDL', function () {

    it(`Binary unsigned`, async function () {
        const code_dummy = '"0011"';
        const expected_number = {
            signed_n: 0,
            unsigned_n: 3,
            is_multi: false,
            is_ok: true
        };
        const current_number = vhdlHover(code_dummy);
        deepEqual(current_number, expected_number);
    });

    it(`Binary unsigned or signed`, async function () {
        const code_dummy = '"1101"';
        const expected_number = {
            signed_n: -3,
            unsigned_n: 13,
            is_multi: true,
            is_ok: true
        };
        const current_number = vhdlHover(code_dummy);
        deepEqual(current_number, expected_number);
    });

    it(`Binary unsigned or signed with separator`, async function () {
        const code_dummy = '"1_10_0"';
        const expected_number = {
            signed_n: -4,
            unsigned_n: 12,
            is_multi: true,
            is_ok: true
        };
        const current_number = vhdlHover(code_dummy);
        deepEqual(current_number, expected_number);
    });

    it(`Hexadeximal unsigned`, async function () {
        const code_dummy = 'x"0aB0"';
        const expected_number = {
            signed_n: 0,
            unsigned_n: 2736,
            is_multi: false,
            is_ok: true
        };
        const current_number = vhdlHover(code_dummy);
        deepEqual(current_number, expected_number);
    });

    it(`Hexadeximal unsigned or signed`, async function () {
        const code_dummy = 'x"aaB0"';
        const expected_number = {
            signed_n: -21840,
            unsigned_n: 43696,
            is_multi: true,
            is_ok: true
        };
        const current_number = vhdlHover(code_dummy);
        deepEqual(current_number, expected_number);
    });

    it(`Hexadeximal unsigned or signed with separator`, async function () {
        const code_dummy = 'x"a_a_b0"';
        const expected_number = {
            signed_n: -21840,
            unsigned_n: 43696,
            is_multi: true,
            is_ok: true
        };
        const current_number = vhdlHover(code_dummy);
        deepEqual(current_number, expected_number);
    });

    it(`Octal unsigned`, async function () {
        const code_dummy = 'o"0175"';
        const expected_number = {
            signed_n: 0,
            unsigned_n: 125,
            is_multi: false,
            is_ok: true
        };
        const current_number = vhdlHover(code_dummy);
        deepEqual(current_number, expected_number);
    });

    it(`Octal unsigned or signed`, async function () {
        const code_dummy = 'O"232"';
        const expected_number = {
            signed_n: -102,
            unsigned_n: 154,
            is_multi: true,
            is_ok: true
        };
        const current_number = vhdlHover(code_dummy);
        deepEqual(current_number, expected_number);
    });

    it(`Octal unsigned or signed with separator`, async function () {
        const code_dummy = 'o"2_3_2"';
        const expected_number = {
            signed_n: -102,
            unsigned_n: 154,
            is_multi: true,
            is_ok: true
        };
        const current_number = vhdlHover(code_dummy);
        deepEqual(current_number, expected_number);
    });
});

describe('Verilog integer hover', () => {
    it.each([
        ["4'b0011", 4, false, '3', '3'],
        ["4'b1_10_0", 4, false, '12', '-4'],
        ["8'b1", 8, false, '1', '1'],
        ["8'shF", 8, true, '15', '15'],
        ["5'haaB0", 5, false, '16', '-16'],
        ["4'o232", 4, false, '10', '-6'],
        ["12'O232", 12, false, '154', '154'],
        ["8 'SD 255", 8, true, '255', '-1'],
        ["'hFF", 32, false, '255', '255'],
        ["'hFFFF_FFFF", 32, false, '4294967295', '-1'],
        ["'h1_FFFF_FFFF", 33, false, '8589934591', '-1'],
        ["27_195_000", 32, true, '27195000', '27195000'],
        ["2147483648", 33, true, '2147483648', '2147483648'],
        ["64'HFFFF_FFFF_FFFF_FFFF", 64, false, '18446744073709551615', '-1']
    ])('converts %s using its bit width and preserves the literal signedness', (literal, width, isSigned, unsigned, signed) => {
        expect(parseVerilogNumber(literal)).toMatchObject({
            kind: 'integer', width, isSigned, unsigned: BigInt(unsigned), signed: BigInt(signed)
        });
    });

    it.each(["8'hFF", "8 'SD 255", "'B110", "27_000", "'1", "8'h1x", "8'o?", "8'dz"])(
        'finds the complete %s at every position in the literal', literal => {
            const prefix = 'assign a = ';
            const line = prefix + literal + ';';
            for (let column = prefix.length; column < line.length - 1; column++) {
                expect(verilogNumberAt(line, column)).toMatchObject({
                    start: prefix.length, end: line.length - 1, literal
                });
            }
        });

    it("describes X/Z digits and context-sized fills without inventing a decimal value", () => {
        expect(parseVerilogNumber("8'h1X")).toEqual({ kind: 'unknown' });
        expect(parseVerilogNumber("8'o?")).toEqual({ kind: 'unknown' });
        expect(parseVerilogNumber("'1")).toEqual({ kind: 'fill', bit: '1' });
        expect(parseVerilogNumber("'Z")).toEqual({ kind: 'fill', bit: 'z' });
    });

    it.each(['signal_hFF', 'bus_b011', '12.5', '1.2e-3', '10ns', "8'b102", "8'd5x", "8'h_ff",
        '"123"', "// 8'hFF", "/* 8'hFF */", "\\bus8  ", "0'd0", "999999999'd1"])(
        'ignores unsupported or invalid numeric text in %s', text => {
            for (let column = 0; column < text.length; column++) {
                expect(verilogNumberAt(text, column)).toBeUndefined();
            }
        });
});
