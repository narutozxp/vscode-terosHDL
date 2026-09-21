import * as path from 'path';
import * as vscode from 'vscode';
import type { Multi_project_manager } from 'colibri/project_manager/multi_project_manager';
import type { VerilogModule } from 'colibri/parser/ts_verilog/project_model';
import { FileSymbolCache, fileKey } from './fileCache';
import { ProjectSymbolIndex } from './projectIndex';
import type { Logger } from '../ctags/Logger';
import { GlobalConfigManager } from 'colibri/config/config_manager';
import { getIndexingSettings } from './settings';

const sourceGlob = '**/*.{v,sv,vh,svh}';
const excludedGlob = '**/{node_modules,.git,out,dist,build}/**';

/** Resolves explicit HDL projects first, then the configured fallback scope. */
export class ProjectLanguageService {
    private index: ProjectSymbolIndex;
    private workspaceFiles = new Map<string, Promise<string[]>>();
    private externalDirectories = new Set<string>();
    private bufferModels = new Map<string, { document: vscode.TextDocument; version: number; models: Promise<VerilogModule[]> }>();
    private disposed = false;
    private configSubscription: { dispose(): void };

    constructor(private cache: FileSymbolCache, private manager: Multi_project_manager,
        private context: vscode.ExtensionContext, private logger: Logger) {
        this.index = new ProjectSymbolIndex(cache, (file, error) => logger.log(`Cannot index ${file}: ${error}`));
        context.subscriptions.push(this, cache);
        const watcher = vscode.workspace.createFileSystemWatcher('**/*.{v,sv,vh,svh,vhd,vhdl,tcl}');
        this.watch(watcher);
        context.subscriptions.push(vscode.workspace.onDidSaveTextDocument(document => {
            if (document.uri.scheme === 'file') { cache.invalidate(document.uri.fsPath); }
        }));
        context.subscriptions.push(vscode.workspace.onDidCloseTextDocument(document => this.bufferModels.delete(document.uri.toString())));
        context.subscriptions.push(vscode.workspace.onDidChangeTextDocument?.(event => {
            if (getIndexingSettings().liveParsing) {
                cache.buffers.changed(event.document, event.contentChanges);
            }
        }) ?? { dispose() {} });
        context.subscriptions.push(vscode.workspace.onDidCloseTextDocument(document => cache.closeBuffer(document)));
        this.configSubscription = GlobalConfigManager.getInstance().onDidChange(() => {
            this.bufferModels.clear();
            this.workspaceFiles.clear();
            for (const document of vscode.workspace.textDocuments) {
                if (!getIndexingSettings().liveParsing) {
                    cache.closeBuffer(document);
                }
            }
        });
        context.subscriptions.push(this.configSubscription);
        context.subscriptions.push(vscode.workspace.onDidChangeWorkspaceFolders(() => this.workspaceFiles.clear()));
    }

    private watch(watcher: vscode.FileSystemWatcher): void {
        const changed = (uri: vscode.Uri) => { this.cache.invalidate(uri.fsPath); };
        const membershipChanged = (uri: vscode.Uri) => { changed(uri); this.workspaceFiles.clear(); };
        this.context.subscriptions.push(watcher, watcher.onDidChange(changed),
            watcher.onDidCreate(membershipChanged), watcher.onDidDelete(membershipChanged));
    }

    private watchExternal(files: string[]): void {
        for (const file of files) {
            if (vscode.workspace.getWorkspaceFolder(vscode.Uri.file(file))) { continue; }
            const directory = path.dirname(file);
            if (this.externalDirectories.has(directory)) { continue; }
            this.externalDirectories.add(directory);
            this.watch(vscode.workspace.createFileSystemWatcher(new vscode.RelativePattern(directory, '*.{v,sv,vh,svh}')));
        }
    }

    private async project(document: vscode.TextDocument): Promise<{ id: string; files: string[] }> {
        const current = fileKey(document.uri.fsPath);
        const projects = this.manager.get_projects();
        let selected: typeof projects[number] | undefined;
        try { selected = this.manager.get_selected_project(); } catch { /* No explicit project. */ }
        const candidates = selected ? [selected, ...projects.filter(project => project !== selected)] : projects;
        for (const project of candidates) {
            const files = project.get_file().map(file => file.name).filter(file => path.isAbsolute(file));
            if (files.some(file => fileKey(file) === current)) {
                this.watchExternal(files);
                return { id: `project:${project.get_name()}`, files };
            }
        }
        const scope = getIndexingSettings().scope;
        if (scope !== 'workspace') {
            const files = [...new Set([
                ...vscode.workspace.textDocuments.filter(open => open.uri.scheme === 'file' &&
                    /\.(?:v|sv|vh|svh)$/i.test(open.uri.fsPath)).map(open => fileKey(open.uri.fsPath)), current
            ])];
            this.watchExternal(files);
            return { id: 'openFiles', files };
        }
        const folder = vscode.workspace.getWorkspaceFolder(document.uri);
        if (!folder) { return { id: `file:${current}`, files: [current] }; }
        const id = folder.uri.toString();
        let files = this.workspaceFiles.get(id);
        if (!files) {
            files = Promise.resolve(vscode.workspace.findFiles(new vscode.RelativePattern(folder, sourceGlob), excludedGlob))
                .then(uris => uris.map(uri => uri.fsPath)).catch(error => { this.workspaceFiles.delete(id); throw error; });
            this.workspaceFiles.set(id, files);
        }
        return { id: `workspace:${id}`, files: [...new Set([...(await files), current])] };
    }

    async modules(document: vscode.TextDocument): Promise<VerilogModule[]> {
        if (this.disposed || document.isClosed || document.uri.scheme !== 'file') { return []; }
        const project = await this.project(document);
        const live = getIndexingSettings().liveParsing;
        // Every open project file can supply an unsaved interface to consumers in another file.
        const membership = new Set(project.files.map(fileKey));
        const overlays = new Map<string, vscode.TextDocument>();
        if (live) {
            for (const open of vscode.workspace.textDocuments) {
                if (!open.isClosed && open.isDirty !== false && open.uri.scheme === 'file' && /\.(?:v|sv|vh|svh)$/i.test(open.uri.fsPath) && membership.has(fileKey(open.uri.fsPath))) {
                    overlays.set(fileKey(open.uri.fsPath), open);
                }
            }
        }
        overlays.set(fileKey(document.uri.fsPath), document);
        // Live overlays already provide these modules. Do not parse their saved
        // copies again as part of the project index.
        this.index.setFiles(project.id, live ? project.files.filter(file => !overlays.has(fileKey(file))) : project.files);
        const models = await this.index.modules(project.id, live);
        const local = await Promise.all([...overlays.values()].map(open => this.bufferModules(open, live)));
        return [...models.filter(model => !overlays.has(fileKey(model.filePath))), ...local.flat()];
    }

    private async bufferModules(document: vscode.TextDocument, live: boolean): Promise<VerilogModule[]> {
        const key = document.uri.toString();
        let buffer = this.bufferModels.get(key);
        if (!buffer || buffer.document !== document || buffer.version !== document.version) {
            buffer = { document, version: document.version, models: live ? this.cache.buffers.get(document).then(snapshot => snapshot.modules) :
                this.cache.parseBuffer(document.getText(), document.uri.fsPath) };
            this.bufferModels.set(key, buffer);
        }
        let local: VerilogModule[];
        try { local = await buffer.models; }
        catch (error) {
            if (this.bufferModels.get(key) === buffer) { this.bufferModels.delete(key); }
            throw error;
        }
        return local;
    }

    warm(document: vscode.TextDocument): void {
        void this.modules(document).catch(error => this.logger.log(`Project indexing failed: ${error}`));
    }

    dispose(): void {
        this.disposed = true; this.index.dispose(); this.workspaceFiles.clear(); this.bufferModels.clear();
        this.configSubscription.dispose();
    }
}
