// Copyright 2024
// Carlos Alberto Ruiz Naranjo [carlosruiznaranjo@gmail.com]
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

import { LANGUAGE } from 'colibri/common/general';
import { isExternalLinterEnabled } from 'colibri/linter/common';
import { Linter_manager } from '../linter';
import { buildTitle, appendMsg, replaceByResult, INTROICON } from './utils';

const HELP = 'https://terostechnology.github.io/terosHDLdoc/docs/guides/linter';

export async function checkLinter(linterManager: Linter_manager) {
    let isOk = true;

    let msg = '';
    msg += buildTitle('Checking Linter configuration', HELP);

    const vhdlErrorLinter = linterManager.vhdlErrorLinter;
    const verilogErrorLinter = linterManager.verilogErrorLinter;
    const vhdlStyleLinter = linterManager.vhdlStyleLinter;
    const verilogStyleLinter = linterManager.verilogStyleLinter;

    const linterList = [vhdlErrorLinter, verilogErrorLinter, vhdlStyleLinter, verilogStyleLinter];
    for (const linter of linterList) {
        const language = linter.lang;
        const linterName = linter.get_linter_name();
        const linterOptions = linter.get_options(language);
        const linterInstance = linter.linter;
        const linterMode = linter.mode;

        const languageMsg = language === LANGUAGE.VHDL ? 'VHDL' : 'Verilog/SV';

        const msgInstallationPath = linterOptions.path === '' ? 'System path' : `"${linterOptions.path}"`;

        const msgChecking = `${INTROICON} Checking linter ${linterMode} with ${linterName} for ${languageMsg}. Current configured installation path: ${msgInstallationPath}\n`;
        const msgDisabled = `${INTROICON} Linter ${linterMode} for ${languageMsg} is disabled. Skipping configuration check.\n`;

        if (isExternalLinterEnabled(linterName)) {
            msg += msgChecking;
            const result = await linterInstance.checkLinterConfiguration(linterName, linterOptions.path);
            msg = appendMsg(result, msg, 'linter');
            if (!result.successfulConfig) {
                isOk = false;
            }
        } else {
            msg += linterName === 'none' ?
                `${INTROICON} VHDL-LS handles VHDL syntax diagnostics. Skipping external linter configuration check.\n` :
                msgDisabled;
        }

        msg += '\n\n';
    }

    return replaceByResult(msg, isOk);
}
