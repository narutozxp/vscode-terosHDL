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
import { Multi_project_manager } from 'colibri/project_manager/multi_project_manager';
import * as utils from './utils/utils';
import { e_formatter_general_formatter_verilog, e_formatter_general_formatter_vhdl } from 'colibri/config/config_declaration';
import { globalLogger } from '../logger';
import { LANGUAGE } from 'colibri/common/general';
import * as FormatterManager from 'colibri/formatter/formatter';

class Formatter {

    private manager: Multi_project_manager;
    public lang: LANGUAGE;

    ////////////////////////////////////////////////////////////////////////////////////////////////////////////////////
    // Constructor
    ////////////////////////////////////////////////////////////////////////////////////////////////////////////////////
    constructor(lang: LANGUAGE, manager: Multi_project_manager) {
        this.manager = manager;
        this.lang = lang;
    }

    ////////////////////////////////////////////////////////////////////////////////////////////////////////////////////
    // Configuration
    ////////////////////////////////////////////////////////////////////////////////////////////////////////////////////
    public get_formatter_name() {
        const config = utils.getConfig(this.manager);
        if (this.lang === LANGUAGE.VHDL) {
            return config.formatter.general.formatter_vhdl;
        }
        else {
            return config.formatter.general.formatter_verilog;
        }
    }

    public get_formatter_config() {
        const configCurrent = utils.getConfig(this.manager);
        if (this.lang === LANGUAGE.VHDL) {
            const formatter_name = configCurrent.formatter.general.formatter_vhdl;
            if (formatter_name === e_formatter_general_formatter_vhdl.standalone) {
                return configCurrent.formatter.standalone;
            }
            else if (formatter_name === e_formatter_general_formatter_vhdl.vsg) {
                return configCurrent.tools.vsg;
            }
            else {
                return configCurrent.formatter.standalone;
            }
            }
        else {
            const formatter_name = configCurrent.formatter.general.formatter_verilog;
            if (formatter_name === e_formatter_general_formatter_verilog.istyle) {
                return configCurrent.formatter.istyle;
            }
            else if (formatter_name === e_formatter_general_formatter_verilog.s3sv) {
                return configCurrent.formatter.s3sv;
            }
            else if (formatter_name === e_formatter_general_formatter_verilog.verible) {
                const config = {
                    format_args : configCurrent.formatter.verible.format_args,
                    path: configCurrent.tools.verible.installation_path
                };
                return config;
            }
            else {
                return configCurrent.formatter.istyle;
            }
        }
    }

    public getFormatter() {
        const formatter_name = this.get_formatter_name();
        const formatter = new FormatterManager.Formatter();
        return formatter.get_formatter(formatter_name);
    }

    public getInstallationPath() : string{
        const formatterName = this.get_formatter_name();
        if (formatterName === e_formatter_general_formatter_verilog.verible) {
            const config = utils.getConfig(this.manager);
            return config.tools.verible.installation_path;
        }
        else if (formatterName === e_formatter_general_formatter_vhdl.vsg) {
            const config = utils.getConfig(this.manager);
            return config.tools.vsg.installation_path;
        }
        return '';
    }

    public async format(code) {
        const formatter_name = this.get_formatter_name();
        const formater_config = this.get_formatter_config();
        const formatter = new FormatterManager.Formatter();
        const pypath = utils.getConfig(this.manager).general.general.pypath;
        const result = await formatter.format_from_code(formatter_name, code, formater_config, pypath);
        if (result.successful === false){
            globalLogger.info("Error format code.");
            globalLogger.debug(result.command);
            
            // Add detailed error information
            if (result.message) {
                globalLogger.error(`Formatter error details: ${result.message}`);
                
                // Extract line and column information from VSG error messages
                const lineMatch = result.message.match(/@ Line (\d+), Column (\d+)/);
                if (lineMatch) {
                    const line = lineMatch[1];
                    const column = lineMatch[2];
                    globalLogger.error(`Error location: Line ${line}, Column ${column}`);
                }
                
                // Extract expected vs found information
                const expectingMatch = result.message.match(/Expecting : (.+)/);
                const foundMatch = result.message.match(/Found     : (.+)/);
                if (expectingMatch && foundMatch) {
                    globalLogger.error(`Expected: '${expectingMatch[1].trim()}', Found: '${foundMatch[1].trim()}'`);
                }
                
                // Extract file processing error
                const fileErrorMatch = result.message.match(/Error while processing (.+?):/);
                if (fileErrorMatch) {
                    globalLogger.error(`Failed to process file: ${fileErrorMatch[1]}`);
                }
            }
        }
        else{
            globalLogger.info("The code has been formatted successfully.");
        }
        return result;
    }
}

export class Formatter_manager {
    public readonly formatterVhdl: Formatter;
    public readonly formatterVerilog: Formatter;

    ////////////////////////////////////////////////////////////////////////////////////////////////////////////////////
    // Constructor
    ////////////////////////////////////////////////////////////////////////////////////////////////////////////////////
    constructor(context: vscode.ExtensionContext, manager: Multi_project_manager) {
        this.formatterVhdl = new Formatter(LANGUAGE.VHDL, manager);
        this.formatterVerilog = new Formatter(LANGUAGE.VERILOG, manager);

        const selector = [{ scheme: 'file', language: 'vhdl' }, { scheme: 'file', language: 'verilog' },
            { scheme: 'file', language: 'systemverilog' }];
        context.subscriptions.push(
            vscode.languages.registerDocumentFormattingEditProvider(selector, {
                provideDocumentFormattingEdits: (document, _options, token) =>
                    this.format(document, getDocumentRange(document), token)
            }),
            vscode.languages.registerDocumentRangeFormattingEditProvider(selector, {
                provideDocumentRangeFormattingEdits: (document, range, _options, token) =>
                    this.format(document, range, token)
            }),
            vscode.commands.registerCommand(
                'zhdl.format',
                () => vscode.commands.executeCommand('editor.action.format')
            )
        );
    }

    private async format(document: vscode.TextDocument, range: vscode.Range,
        token: vscode.CancellationToken): Promise<vscode.TextEdit[]> {
        if (token.isCancellationRequested) { return []; }

        const version = document.version;
        const formatter = document.languageId === 'vhdl' ? this.formatterVhdl : this.formatterVerilog;
        const result = await formatter.format(document.getText(range));
        if (!result.successful || token.isCancellationRequested || version !== document.version) { return []; }
        return [vscode.TextEdit.replace(range, result.code_formatted)];
    }
}

export const getDocumentRange = (document: vscode.TextDocument): vscode.Range => {
    const lastLineId = document.lineCount - 1;
    return new vscode.Range(
        0,
        0,
        lastLineId,
        document.lineAt(lastLineId).text.length
    );
};
