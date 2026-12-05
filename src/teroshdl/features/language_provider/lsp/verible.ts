/* ------------------------------------------------------------------------------------------
 * MIT License
 * Copyright (c) 2020 Henrik Bohlin
 * Full license text can be found in /LICENSE or at https://opensource.org/licenses/MIT.
 * ------------------------------------------------------------------------------------------ */
'use strict';
import * as fs from 'fs-extra';
import * as path from 'path';
import vscode = require('vscode');
import { ExtensionContext } from 'vscode';
import type { Multi_project_manager } from 'colibri/project_manager/multi_project_manager';
import { getConfig } from '../../utils/utils';

import {
    DocumentDiagnosticRequest,
    DocumentFormattingRequest,
    DocumentOnTypeFormattingRequest,
    DocumentRangeFormattingRequest,
    DynamicFeature,
    LanguageClient,
    LanguageClientOptions,
    ServerOptions,
    RevealOutputChannelOn,
    StaticFeature
} from 'vscode-languageclient/node';

const isWindows = process.platform === 'win32';
const languageServerBinaryName = 'verible-verilog-ls';
let languageServer: string;

const excludedFeatures = new Set<string>([
    DocumentFormattingRequest.method,
    DocumentRangeFormattingRequest.method,
    DocumentOnTypeFormattingRequest.method,
    // The bundled server already sends push diagnostics. Use one diagnostic collection.
    DocumentDiagnosticRequest.method
]);

class VeribleLanguageClient extends LanguageClient {
    override registerFeature(feature: StaticFeature | DynamicFeature<unknown>): void {
        // Formatter_manager owns formatting registrations and selects the configured backend.
        if (DynamicFeature.is(feature) && excludedFeatures.has(feature.registrationType.method)) {
            return;
        }
        super.registerFeature(feature);
    }
}

export class Verilbe_lsp {
    private client: LanguageClient | undefined = undefined;
    private context: ExtensionContext;
    private languageServerDisposable;
    private manager: Multi_project_manager;
    public stop_client: boolean = false;
    private errorCounter = 0;

    constructor(context: ExtensionContext, manager: Multi_project_manager, private fileListPath: string) {
        this.context = context;
        this.manager = manager;

        this.context.subscriptions.push(
            vscode.commands.registerCommand('zhdl.verible.restart', async () => {
                // if (this.client != undefined && this.client.isRunning() && this.client.state === State.Running) {
                //     try {
                //         this.client.stop().finally(async () => {
                //             await this.run();
                //         });
                //     } catch (error) {
                //         this.errorCounter++;
                //         this.client.dispose();
                //         this.client = undefined;
                //         console.log(error);
                //         if (this.errorCounter < 5) {
                //             await this.run();
                //         }
                //     }
                // }
            })
        );
    }

    async run(): Promise<boolean> {
        const languageServerDir = this.context.asAbsolutePath(path.join('server', 'verible'));
        const current_language_server_version = this.embeddedVersion(languageServerDir);

        languageServer = path.join(
            'server',
            'verible',
            current_language_server_version,
            languageServerBinaryName + (isWindows ? '.exe' : '')
        );
        // Get language server configuration and command to start server
        let serverOptions: ServerOptions;
        serverOptions = this.getServerOptionsEmbedded(this.context);

        // Options to control the language client
        let clientOptions: LanguageClientOptions = {
            documentSelector: [{ scheme: 'file', language: 'verilog' }, { scheme: 'file', language: 'systemverilog' }],
            revealOutputChannelOn: RevealOutputChannelOn.Never,
            middleware: {
                // Ctags already supplies the outline and maintains the symbol completion cache.
                provideDocumentSymbols: () => [],
                handleDiagnostics: (uri, diagnostics, next) => {
                    next(uri, this.syntaxLintEnabled() ? diagnostics : []);
                }
            }
        };

        // Create the language client
        this.client = new VeribleLanguageClient('verible-verilog-ls', 'Verible', serverOptions, clientOptions);

        let server_path = this.context.asAbsolutePath(languageServer);
        let is_alive = await this.check_run(server_path);
        if (is_alive === false) {
            return false;
        }

        // Start the client. This will also launch the server
        this.languageServerDisposable = await this.client.start();
        this.context.subscriptions.push(this.languageServerDisposable);

        return true;
    }

    public supportsHover(): boolean {
        return !!this.client?.initializeResult?.capabilities.hoverProvider;
    }

    private syntaxLintEnabled(): boolean {
        return getConfig(this.manager).linter.general.linter_verilog !== 'disabled';
    }

    public refreshDiagnosticSettings(): void {
        if (!this.syntaxLintEnabled()) { this.client?.diagnostics?.clear(); }
    }

    async check_run(binPath: string) {
        let command = binPath + ' --version';
        // eslint-disable-next-line no-console
        console.log(`[colibri][info] Linting with command: ${command}`);
        const exec = require('child_process').exec;
        return new Promise((resolve) => {
            exec(command, (err, stdout: string, stderr: string) => {
                if (stderr !== '') {
                    console.log(`[verible][info] ${stderr}`);
                }
                const combined = (stdout + stderr).toLowerCase();
                if (err !== null || !combined.includes('version')) {
                    resolve(false);
                } else {
                    resolve(true);
                }
            });
        });
    }

    async deactivate() {
        if (!this.client) {
            return undefined;
        }
        await this.client.stop(1000);
    }

    embeddedVersion(languageServerDir: string): string {
        try {
            const binaryName = languageServerBinaryName + (isWindows ? '.exe' : '');
            const dirs = fs.readdirSync(languageServerDir)
                .filter(dir => fs.existsSync(path.join(languageServerDir, dir, binaryName)))
                .sort((a, b) => b.localeCompare(a, undefined, { numeric: true }));
            // Ignore obsolete directories retained by filesystems with open binaries.
            return dirs.length > 0 ? dirs[0] : '0.0.0';
        } catch {
            return '0.0.0';
        }
    }

    getServerOptionsEmbedded(context: ExtensionContext) {
        const args = ["--file_list_path", this.fileListPath, '--ruleset=none'];

        let serverCommand = context.asAbsolutePath(languageServer);
        let serverOptions: ServerOptions = {
            run: {
                command: serverCommand,
                args: args
            },
            debug: {
                command: serverCommand,
                args: args
            }
        };
        return serverOptions;
    }
}
