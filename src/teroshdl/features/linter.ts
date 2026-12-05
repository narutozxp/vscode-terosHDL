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
import { Multi_project_manager } from '../../colibri/project_manager/multi_project_manager';
import * as utils from './utils/utils';
import { LANGUAGE } from '../../colibri/common/general';
import * as linterManager from '../../colibri/linter/linter';
import { isExternalLinterEnabled, l_options, LINTER_ERROR_SEVERITY, t_linter_name } from '../../colibri/linter/common';
import {
    e_linter_general_linter_verilog,
    e_linter_general_linter_vhdl,
    e_linter_general_lstyle_verilog,
    e_linter_general_lstyle_vhdl
} from '../../colibri/config/config_declaration';
import { buildnvcArgs } from '../../colibri/project_manager/tool/nvc/commandBuilder';

enum LINTER_MODE {
    STYLE = "style",
    ERRORS = "errors",
}

class Linter {
    protected diagnostic_collection = vscode.languages.createDiagnosticCollection();
    private linter_availability_cache = new Map<string, boolean>();
    private notified_unavailable_linter = new Set<string>();
    private configGeneration = 0;

    public mode: LINTER_MODE;
    private manager: Multi_project_manager;
    public lang: LANGUAGE;
    public linter = new linterManager.Linter();

    ////////////////////////////////////////////////////////////////////////////////////////////////////////////////////
    // Constructor
    ////////////////////////////////////////////////////////////////////////////////////////////////////////////////////
    constructor(mode: LINTER_MODE, lang: LANGUAGE, manager: Multi_project_manager) {
        this.manager = manager;
        this.mode = mode;
        this.lang = lang;
    }

    private build_nvc_lint_arguments(config: ReturnType<typeof utils.getConfig>): string {
        const { baseArgs } = buildnvcArgs(config.tools.nvc, 'analyze');
        const syntaxBaseArgs = baseArgs.filter((arg) => !arg.startsWith('--work='));
        const customArguments = config.linter.nvc.arguments.trim();
        return [...syntaxBaseArgs, ...config.tools.nvc.check_syntax_options, customArguments]
            .filter((arg) => arg !== '')
            .join(' ');
    }

    private show_linter_unavailable_message(linter_name: string, installation_path: string) {
        if (linter_name === e_linter_general_linter_vhdl.nvc) {
            const configuredPath = installation_path === '' ? 'PATH del sistema' : installation_path;
            const message = 'ZHDL cannot find NVC. '
                + 'Configure tools.nvc.installation_path in the ZHDL settings, '
                + `or make sure nvc is available in the system PATH ${configuredPath}.`;
            vscode.window.showWarningMessage(
                message
            );
            return;
        }

        vscode.window.showWarningMessage(
            `ZHDL can't find the linter ${linter_name}. Check its installation_path or the system PATH.`
        );
    }

    private async ensure_linter_available(linterName: t_linter_name, path: string, isCurrent: () => boolean): Promise<boolean> {
        const cacheKey = `${linterName}|${path}`;

        const cachedAvailability = this.linter_availability_cache.get(cacheKey);
        if (cachedAvailability !== undefined) {
            return cachedAvailability;
        }

        const result = await this.linter.checkLinterConfiguration(linterName, path);
        if (!isCurrent()) { return false; }
        this.linter_availability_cache.set(cacheKey, result.successfulConfig);

        if (result.successfulConfig === false && this.notified_unavailable_linter.has(cacheKey) === false) {
            this.notified_unavailable_linter.add(cacheKey);
            this.show_linter_unavailable_message(linterName, path);
        }

        return result.successfulConfig;
    }

    public clear_linter_availability_cache() {
        this.configGeneration++;
        this.linter_availability_cache.clear();
        this.notified_unavailable_linter.clear();
    }

    ////////////////////////////////////////////////////////////////////////////////////////////////////////////////////
    // Configuration
    ////////////////////////////////////////////////////////////////////////////////////////////////////////////////////
    public get_linter_name() {
        const config = utils.getConfig(this.manager);
        if (this.lang === LANGUAGE.VHDL && this.mode === LINTER_MODE.ERRORS) {
            return config.linter.general.linter_vhdl;
        }
        else if ((this.lang === LANGUAGE.VERILOG
            || this.lang === LANGUAGE.SYSTEMVERILOG)
            && this.mode === LINTER_MODE.ERRORS) {
            return config.linter.general.linter_verilog;
        }
        else if (this.lang === LANGUAGE.VHDL && this.mode === LINTER_MODE.STYLE) {
            return config.linter.general.lstyle_vhdl;
        }
        else {
            return config.linter.general.lstyle_verilog;
        }
    }

    public get_options(lang: LANGUAGE): l_options {
        let path = "";
        let argument = "";
        const linter_name = this.get_linter_name();
        const config = utils.getConfig(this.manager);

        if (linter_name === e_linter_general_linter_vhdl.ghdl){
            path = config.tools.ghdl.installation_path;
            argument = config.linter.ghdl.arguments;
        }
        else if (linter_name === e_linter_general_linter_vhdl.modelsim &&
                lang === LANGUAGE.VHDL){
            path = config.tools.modelsim.installation_path;
            argument = config.linter.modelsim.vhdl_arguments;
        }
        else if (linter_name === e_linter_general_linter_vhdl.vivado &&
                lang === LANGUAGE.VHDL){
            path = config.tools.vivado.installation_path;
            argument = config.linter.vivado.vhdl_arguments;
        }
        else if (linter_name === e_linter_general_linter_verilog.icarus){
            path = config.tools.icarus.installation_path;
            argument = config.linter.icarus.arguments;
        }
        else if (linter_name === e_linter_general_linter_verilog.modelsim &&
                lang !== LANGUAGE.VHDL){
            path = config.tools.modelsim.installation_path;
            argument = config.linter.modelsim.verilog_arguments;
        }
        else if (linter_name === e_linter_general_linter_verilog.verilator){
            path = config.tools.verilator.installation_path;
            argument = config.linter.verilator.arguments;
        }
        else if (linter_name === e_linter_general_linter_verilog.vivado &&
                lang !== LANGUAGE.VHDL){
            path = config.tools.vivado.installation_path;
            argument = config.linter.vivado.verilog_arguments;
        }
        else if (linter_name === e_linter_general_lstyle_vhdl.vsg) {
            path = config.tools.vsg.installation_path;
            argument = config.tools.vsg.style_config;
        }
        else if (linter_name === e_linter_general_lstyle_verilog.verible){
            path = config.tools.verible.installation_path;
            argument = config.linter.verible.arguments;
        }
        else if (linter_name === e_linter_general_linter_vhdl.nvc){
            path = config.tools.nvc.installation_path;
            argument = this.build_nvc_lint_arguments(config);
        }

        const options: l_options = {
            path: path,
            argument: argument
        };
        return options;
    }

    ////////////////////////////////////////////////////////////////////////////////////////////////////////////////////
    // Lint
    ////////////////////////////////////////////////////////////////////////////////////////////////////////////////////
    public check_lang(document_lang:LANGUAGE) :boolean{
        if (document_lang === this.lang){
            return true;
        }
        else if(document_lang === LANGUAGE.SYSTEMVERILOG 
            && this.lang === LANGUAGE.VERILOG){
            return true;
        }
        return false;
    }

    public async lint(doc: vscode.TextDocument, use_document_text = false) {
        if (!doc || doc.isClosed) {
            return;
        }

        const lang = utils.get_document_lang(doc);
        if (this.check_lang(lang) === false) {
            return;
        }
        const linter_name = this.get_linter_name();
        if (!isExternalLinterEnabled(linter_name)) {
            this.diagnostic_collection.delete(doc.uri);
            return;
        }

        const generation = this.configGeneration;
        const version = doc.version;
        const isCurrent = () => !doc.isClosed && doc.version === version &&
            this.configGeneration === generation && this.get_linter_name() === linter_name;
        const options = this.get_options(lang);
        const available = await this.ensure_linter_available(linter_name, options.path, isCurrent);
        if (!isCurrent()) { return; }
        if (!available) {
            this.diagnostic_collection.delete(doc.uri);
            return;
        }

        const current_path = doc.uri.fsPath;
        const errors = use_document_text || doc.isDirty
            ? await this.linter.lint_from_code(linter_name, doc.getText(), options, current_path)
            : await this.linter.lint_from_file(linter_name, current_path, options);
        if (!isCurrent()) { return; }

        let diagnostics: vscode.Diagnostic[] = [];
        for (var i = 0; i < errors.length; ++i) {
            const line = errors[i].location.position[0];
            let col = errors[i].location.position[1];
            let code = "";
            if (errors[i].code !== undefined) {
                code = errors[i].code;
            }
            else {
                code = errors[i].severity;
            }
            diagnostics.push({
                severity: this.get_severity(errors[i].severity),
                range: new vscode.Range((+line), (+col), (+line), Number.MAX_VALUE),
                message: errors[i]['description'],
                code: code,
                source: `ZHDL: ${linter_name}`
            });
        }
        this.diagnostic_collection.set(doc.uri, diagnostics);
    }

    ////////////////////////////////////////////////////////////////////////////////////////////////////////////////////
    // Severity
    ////////////////////////////////////////////////////////////////////////////////////////////////////////////////////
    get_severity(sev) {
        if (sev === LINTER_ERROR_SEVERITY.ERROR) {
            return vscode.DiagnosticSeverity.Error;
        }
        else if (sev === LINTER_ERROR_SEVERITY.WARNING) {
            return vscode.DiagnosticSeverity.Warning;
        }
        else if (sev === LINTER_ERROR_SEVERITY.INFO) {
            return vscode.DiagnosticSeverity.Information;
        }
        else {
            return vscode.DiagnosticSeverity.Error;
        }
    }

    ////////////////////////////////////////////////////////////////////////////////////////////////////////////////////
    // Diagnostics files
    ////////////////////////////////////////////////////////////////////////////////////////////////////////////////////
    public remove_file_diagnostics(doc: vscode.TextDocument) {
        this.diagnostic_collection.delete(doc.uri);
    }
}

export class Linter_manager {
    protected manager: Multi_project_manager;
    private linter_list: Linter[] = [];
    private lint_timeout_by_uri = new Map<string, NodeJS.Timeout>();
    public vhdlErrorLinter: Linter;
    public verilogErrorLinter: Linter;
    public vhdlStyleLinter: Linter;
    public verilogStyleLinter: Linter;

    ////////////////////////////////////////////////////////////////////////////////////////////////////////////////////
    // Constructor
    ////////////////////////////////////////////////////////////////////////////////////////////////////////////////////
    constructor(context: vscode.ExtensionContext, manager: Multi_project_manager, refreshServerDiagnostics: () => void) {

        this.manager = manager;

        context.subscriptions.push(
            vscode.commands.registerCommand('zhdl.linter.refresh', () => this.refresh_lint()),
            vscode.commands.registerCommand('zhdl.config.change_config', () => {
                this.clear_linter_availability_cache();
                refreshServerDiagnostics();
                return this.refresh_lint();
            }),
            vscode.workspace.onDidOpenTextDocument(doc => { void this.lint(doc); }),
            vscode.workspace.onDidChangeTextDocument(event => this.schedule_lint(event)),
            vscode.workspace.onDidSaveTextDocument(doc => { void this.lint(doc); }),
            vscode.workspace.onDidCloseTextDocument(doc => this.remove_file_diagnostics(doc))
        );

        this.vhdlErrorLinter = new Linter(LINTER_MODE.ERRORS, LANGUAGE.VHDL, manager);
        this.verilogErrorLinter = new Linter(LINTER_MODE.ERRORS, LANGUAGE.VERILOG, manager);
        this.vhdlStyleLinter = new Linter(LINTER_MODE.STYLE, LANGUAGE.VHDL, manager);
        this.verilogStyleLinter = new Linter(LINTER_MODE.STYLE, LANGUAGE.VERILOG, manager);

        this.linter_list.push(this.vhdlErrorLinter);
        this.linter_list.push(this.verilogErrorLinter);
        this.linter_list.push(this.vhdlStyleLinter);
        this.linter_list.push(this.verilogStyleLinter);

        void this.refresh_lint();
    }

    ////////////////////////////////////////////////////////////////////////////////////////////////////////////////////
    // Diagnostics files
    ////////////////////////////////////////////////////////////////////////////////////////////////////////////////////
    private remove_file_diagnostics(doc: vscode.TextDocument) {
        this.linter_list.forEach(linter => {
            linter.remove_file_diagnostics(doc);
        });
    }

    ////////////////////////////////////////////////////////////////////////////////////////////////////////////////////
    // Lint
    ////////////////////////////////////////////////////////////////////////////////////////////////////////////////////
    async lint(doc: vscode.TextDocument, useDocumentText = false) {
        await Promise.all(this.linter_list.map(linter => linter.lint(doc, useDocumentText)));
    }

    private schedule_lint(event: vscode.TextDocumentChangeEvent) {
        if (event.contentChanges.length === 0) {
            return;
        }

        const uri = event.document.uri.toString();
        const currentTimeout = this.lint_timeout_by_uri.get(uri);
        if (currentTimeout !== undefined) {
            clearTimeout(currentTimeout);
        }

        const timeout = setTimeout(() => {
            this.lint_timeout_by_uri.delete(uri);
            void this.lint(event.document, true);
        }, 250);

        this.lint_timeout_by_uri.set(uri, timeout);
    }

    async refresh_lint() {
        await Promise.all(vscode.workspace.textDocuments.map(doc => this.lint(doc)));
    }

    private clear_linter_availability_cache() {
        this.linter_list.forEach(linter => {
            linter.clear_linter_availability_cache();
        });
    }

}
