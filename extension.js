"use strict";
const vscode = require("vscode");
const fs = require("node:fs/promises");
const path = require("node:path");
const { execFile } = require("node:child_process");
const { promisify } = require("node:util");
const run = promisify(execFile);
const API = "https://xsmmc.caldson.us.ci/api";
let ctx, view, token = "", account = null, repo = "";

async function api(pathname, options = {}) {
  const headers = { accept: "application/json" };
  if (options.body !== undefined) headers["content-type"] = "application/json";
  if (token) headers.authorization = `Bearer ${token}`;
  const res = await fetch(API + pathname, { method: options.method || "GET", headers, body: options.body === undefined ? undefined : JSON.stringify(options.body) });
  const data = await res.json().catch(() => null);
  if (!res.ok) throw new Error((data && data.message) || `HTTP ${res.status}`);
  return data;
}
function post(message) { if (view) view.webview.postMessage(message); }
function html(webview) {
  const n = Math.random().toString(36).slice(2);
  return `<!doctype html><html><head><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src ${webview.cspSource} 'unsafe-inline'; script-src 'nonce-${n}'; worker-src ${webview.cspSource} blob:; connect-src https://xsmmc.caldson.us.ci;"><style>
  body{margin:0;color:var(--vscode-foreground);background:var(--vscode-editor-background);font-family:var(--vscode-font-family);font-size:13px}.top{display:flex;gap:8px;padding:10px;border-bottom:1px solid var(--vscode-panel-border)}.top b{font-size:13px}.top span{margin-left:auto;color:var(--vscode-descriptionForeground);font-size:11px}
  .body{padding:10px;display:grid;gap:8px}input,button{font:inherit;color:var(--vscode-input-foreground)}input{width:100%;box-sizing:border-box;padding:7px;border:1px solid var(--vscode-input-border);border-radius:6px;background:var(--vscode-input-background)}button{padding:7px;border:1px solid var(--vscode-button-background);border-radius:6px;background:var(--vscode-button-background);color:var(--vscode-button-foreground);font-weight:700;cursor:pointer}.ghost{background:transparent!important;color:var(--vscode-foreground)!important;border-color:var(--vscode-panel-border)!important}.hidden{display:none!important}.card{padding:10px;border:1px solid var(--vscode-panel-border);border-radius:8px;background:var(--vscode-sideBar-background)}.muted{color:var(--vscode-descriptionForeground);font-size:11px;line-height:1.5}.status{min-height:18px;color:var(--vscode-descriptionForeground);font-size:11px}
  </style></head><body><div class="top"><b>Vitual Git</b><span id="who">未登录</span><button class="ghost" id="logout">退出</button></div><div class="body">
  <div id="login"><input id="user" placeholder="VTX 登录名"><input id="pass" type="password" placeholder="密码" style="margin-top:6px"><button id="do-login" style="margin-top:6px;width:100%">登录</button><p class="muted">登录后创建 Vitual Git 仓库。</p></div>
  <div id="main" class="hidden"><div class="card"><b id="repo">未创建仓库</b><p class="muted" id="hint">在当前工作区创建本地 Git 仓库。</p></div><button id="init">初始化 Vitual Git 仓库</button><button id="commit">提交当前仓库</button><button class="ghost" id="terminal">打开终端</button><p class="status" id="status"></p></div></div>
  <script nonce="${n}">const v=acquireVsCodeApi();const $=id=>document.getElementById(id);$("do-login").onclick=()=>v.postMessage({type:"login",login:$("user").value.trim(),password:$("pass").value});$("logout").onclick=()=>v.postMessage({type:"logout"});$("init").onclick=()=>v.postMessage({type:"init"});$("commit").onclick=()=>v.postMessage({type:"commit"});$("terminal").onclick=()=>v.postMessage({type:"terminal"});window.addEventListener("message",e=>{const m=e.data||{};if(m.type==="state"){$("who").textContent=m.account?(m.account.username||m.account.login):"未登录";$("login").classList.toggle("hidden",!!m.loggedIn);$("main").classList.toggle("hidden",!m.loggedIn);$("repo").textContent=m.repo||"未创建仓库";$("hint").textContent=m.repo?"仓库路径："+m.repo:"在当前工作区创建本地 Git 仓库。";}if(m.type==="status")$("status").textContent=m.message||""});</script></body></html>`;
}
async function git(args, cwd) { return await run("git", args, { cwd, windowsHide: true }); }
async function handle(message) {
  try {
    if (message.type === "login") { const data = await api("/login", { method: "POST", body: { login: message.login, password: message.password } }); token = data.token; account = data.account; await ctx.secrets.store("vitualGit.token", token); post({ type: "status", message: "登录成功" }); await sendState(); return; }
    if (message.type === "logout") { token = ""; account = null; await ctx.secrets.delete("vitualGit.token"); await sendState(); return; }
    if (!token) throw new Error("请先登录 VTX 账户");
    if (!vscode.workspace.workspaceFolders || !vscode.workspace.workspaceFolders.length) throw new Error("请先打开一个文件夹");
    const root = vscode.workspace.workspaceFolders[0].uri.fsPath;
    if (message.type === "init") {
      const name = await vscode.window.showInputBox({ title: "Vitual Git 仓库名", prompt: "仓库文件夹名", value: "my-vitual-repo" });
      if (!name) return;
      repo = path.join(root, "VitualGit", name);
      await fs.mkdir(repo, { recursive: true });
      await fs.writeFile(path.join(repo, "README.md"), `# ${name}\n\n由 Vitual Git 创建。\n`, "utf8");
      await git(["init"], repo);
      await git(["add", "."], repo);
      await git(["-c", "user.name=Vitual Git", "-c", "user.email=vitualgit@xring.local", "commit", "-m", "Initial commit"], repo);
      await ctx.globalState.update("vitualGit.repo", repo);
      post({ type: "status", message: "仓库已创建" }); await sendState();
    } else if (message.type === "commit") {
      if (!repo) repo = ctx.globalState.get("vitualGit.repo") || "";
      if (!repo) throw new Error("先初始化仓库");
      const messageText = await vscode.window.showInputBox({ title: "提交信息", prompt: "描述本次修改" });
      if (!messageText) return;
      await git(["add", "."], repo);
      await git(["-c", "user.name=Vitual Git", "-c", "user.email=vitualgit@xring.local", "commit", "-m", messageText], repo);
      post({ type: "status", message: "提交完成" }); await sendState();
    } else if (message.type === "terminal") {
      const terminal = vscode.window.createTerminal({ name: "Vitual Git", cwd: repo || root });
      terminal.show();
    }
  } catch (e) { post({ type: "status", message: e.message || String(e) }); }
}
async function sendState() { post({ type: "state", loggedIn: !!token, account, repo }); }
function activate(context) {
  ctx = context;
  context.subscriptions.push(vscode.window.registerWebviewViewProvider("vitualGit.main", { resolveWebviewView(v) { view = v; v.webview.options = { enableScripts: true }; v.webview.html = html(v.webview); v.webview.onDidReceiveMessage(handle); setTimeout(async () => { token = (await ctx.secrets.get("vitualGit.token")) || ""; if (token) { try { const me = await api("/me"); account = me.account; } catch (e) { token = ""; } } repo = ctx.globalState.get("vitualGit.repo") || ""; await sendState(); }, 200); } }, { webviewOptions: { retainContextWhenHidden: true } }), vscode.commands.registerCommand("vitualGit.login", () => vscode.commands.executeCommand("vitualGit.main.focus")), vscode.commands.registerCommand("vitualGit.init", () => handle({ type: "init" })), vscode.commands.registerCommand("vitualGit.commit", () => handle({ type: "commit" })));
}
function deactivate() {}
module.exports = { activate, deactivate };