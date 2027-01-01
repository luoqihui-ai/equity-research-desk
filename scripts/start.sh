#!/bin/bash
# Mac 本地启动器。只复用同一目录的已验证进程，只停止本次启动的子进程组。
set -euo pipefail
umask 077
cd "$(dirname "$0")/.."
root="$(pwd -P)"
export PATH="$HOME/.local/node/bin:/opt/homebrew/bin:/usr/local/bin:$PATH:/usr/sbin"
export NEXT_TELEMETRY_DISABLED=1
export RESEARCH_API=http://127.0.0.1:8216
export RESEARCH_DATA_DIR="$root/data/runtime"
web=http://127.0.0.1:3216
api_pid=
web_pid=

fail() { printf '启动中止：%s\n' "$*" >&2; exit 1; }
for tool in lsof curl; do
    command -v "$tool" >/dev/null || fail "缺少 $tool，无法核对本机服务。"
done

# 仅查询服务身份及健康状态。禁用 curl 的本机配置、代理和重定向。
read_local() {
    curl -q --noproxy '*' --connect-timeout 1 --max-time 4 -fs "$1"
}

listener() {
    lsof -nP -a -iTCP:"$1" -sTCP:LISTEN -t 2>/dev/null | sort -u || true
}

same_project() {
    local process="$1" folder="$2" directory
    [[ "$process" =~ ^[0-9]+$ ]] || return 1
    directory="$(lsof -nP -a -p "$process" -d cwd -Fn 2>/dev/null | sed -n 's/^n//p')" || return 1
    [[ "$directory" == "$root/$folder" || "$directory" == "$root" ]]
}

is_api() {
    local schema
    schema="$(read_local "$RESEARCH_API/openapi.json")" &&
        [[ "$schema" == *"金融投研工作台"* && "$schema" == *"/api/v1/projects/{key}/actions"* ]] &&
        [[ "$(read_local "$RESEARCH_API/api/v1/health")" == '{"status":"ok"}' ]]
}

is_web() {
    local page
    page="$(read_local "$web/")" && [[ "$page" == *"金融投研 · 智能研究工作台"* ]]
}

ready() {
    local port="$1" folder="$2" probe="$3" process
    process="$(listener "$port")"
    same_project "$process" "$folder" && "$probe"
}

# 启用独立后台作业组，使 npm 启动的 Next 子进程可以随本窗口一起退出。
set -m
stop_child() {
    local pid="$1" parent group
    [[ -n "$pid" ]] || return 0
    parent="$(ps -p "$pid" -o ppid= 2>/dev/null | tr -d ' ' || true)"
    group="$(ps -p "$pid" -o pgid= 2>/dev/null | tr -d ' ' || true)"
    [[ "$parent" == "$$" ]] || return 0
    if [[ "$group" == "$pid" ]]; then
        kill -TERM -- "-$pid" 2>/dev/null || true
    else
        kill -TERM "$pid" 2>/dev/null || true
    fi
}
cleanup() {
    trap - EXIT INT HUP TERM
    stop_child "$web_pid"
    stop_child "$api_pid"
}
trap cleanup EXIT
trap 'exit 0' INT HUP TERM

wait_for_service() {
    local pid="$1" port="$2" folder="$3" probe="$4" attempt
    for attempt in {1..90}; do
        kill -0 "$pid" 2>/dev/null || fail "$folder 启动失败，请检查依赖或端口 $port。"
        if ready "$port" "$folder" "$probe"; then return 0; fi
        sleep 0.5
    done
    fail "$folder 启动超时，请检查端口 $port。"
}

existing_api="$(listener 8216)"
existing_web="$(listener 3216)"
if [[ -n "$existing_api" ]]; then
    ready 8216 backend is_api || fail "8216 已被占用或无法核实为本项目后台。请稍后再试。"
fi
if [[ -n "$existing_web" ]]; then
    ready 3216 frontend is_web || fail "3216 已被占用或无法核实为本项目页面。请稍后再试。"
else
    command -v npm >/dev/null || fail "找不到 npm，请核对 Node.js 安装。"
    [[ -x frontend/node_modules/.bin/next ]] || fail "缺少前端依赖，请按 README 安装。"
    printf '正在构建投研工作台，请保留此窗口…\n'
    (cd frontend && npm run build) || fail "构建失败，请查看上方提示。"
fi

if [[ -z "$existing_api" ]]; then
    [[ -x backend/.venv/bin/python ]] || fail "缺少后端虚拟环境，请按 README 安装。"
    [[ -z "$(listener 8216)" ]] || fail "后台端口刚被占用，请稍后重试。"
    printf '正在启动本机研究服务…\n'
    (cd backend && exec .venv/bin/python -m uvicorn app.main:app --host 127.0.0.1 --port 8216 --no-access-log) &
    api_pid=$!
    wait_for_service "$api_pid" 8216 backend is_api
fi
if [[ -z "$existing_web" ]]; then
    [[ -z "$(listener 3216)" ]] || fail "页面端口刚被占用，请稍后重试。"
    printf '正在启动工作台页面…\n'
    (cd frontend && exec npm run start) &
    web_pid=$!
    wait_for_service "$web_pid" 3216 frontend is_web
fi

ready 8216 backend is_api && ready 3216 frontend is_web &&
    [[ "$(read_local "$web/api/v1/health")" == '{"status":"ok"}' ]] ||
    fail "无法确认页面和本机研究服务已连通，未打开浏览器。"

printf '\n金融投研工作台  %s\n' "$web"
printf '打开即可使用。请用同一浏览器和地址继续研究，保留本站 Cookie。\n'
if [[ "${1:-}" == "--open" ]]; then
    open "$web" || printf '请在浏览器中手动打开上方本机地址。\n'
fi
if [[ -z "$api_pid$web_pid" ]]; then
    printf '已复用运行中的工作台，原服务继续运行。\n'
    exit 0
fi

printf '请保留此窗口。按 Control + C 停止本窗口启动的服务。\n'
while sleep 2; do
    for pid in "$api_pid" "$web_pid"; do
        if [[ -n "$pid" ]] && ! kill -0 "$pid" 2>/dev/null; then
            fail "本机服务已退出，请重新打开工作台。"
        fi
    done
done
