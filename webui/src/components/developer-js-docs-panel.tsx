"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { BookOpen, Code2, Database, Loader2, Search, ShieldCheck, TerminalSquare } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { useToast } from "@/hooks/use-toast";
import { useAsyncResource } from "@/hooks/use-async-resource";
import { api } from "@/lib/api";
import type { DeveloperJSDocEntry, DeveloperJSDocs } from "@/lib/api-types";
import { useCopy, type Locale } from "@/lib/copy";
import { cn } from "@/lib/utils";

type TextLocale = "zh-Hans";
type DocParam = NonNullable<DeveloperJSDocEntry["params"]>[number];

interface DeveloperJSDocsPanelProps {
  className?: string;
  onInsertSnippet?: (code: string) => void;
}

type Labels = {
  title: string;
  description: string;
  loading: string;
  loadFailed: string;
  searchPlaceholder: string;
  overviewTab: string;
  contextTab: string;
  functionsTab: string;
  typesTab: string;
  configTab: string;
  examplesTab: string;
  engineTitle: string;
  securityTitle: string;
  securityIntro: string;
  runtimeTitle: string;
  runtimeItems: string[];
  lifecycleTitle: string;
  lifecycleItems: string[];
  functionIntro: string;
  typeIntro: string;
  configIntro: string;
  examplesIntro: string;
  fields: string;
  params: string;
  returns: string;
  required: string;
  optional: string;
  defaultValue: string;
  example: string;
  insert: string;
  mutates: string;
  scope: string;
  blockedTokens: string;
  riskTokens: string;
  noMatches: string;
  configKeys: string;
  envKeys: string;
  bindings: string;
  nativeObjects: string;
  namespaces: string;
  allCategories: string;
};

const labels: Record<TextLocale, Labels> = {
  "zh-Hans": {
    title: "Telegram Bot JS 接口文档",
    description: "面向管理员的完整沙箱参考。此页按当前语言展示运行模型、可用对象、函数参数、返回结构、类型定义、安全边界和示例。",
    loading: "正在加载 JS 接口文档...",
    loadFailed: "加载 JS 接口文档失败",
    searchPlaceholder: "搜索函数、对象、字段、类型或说明...",
    overviewTab: "概览",
    contextTab: "上下文",
    functionsTab: "函数",
    typesTab: "类型",
    configTab: "配置 / 环境",
    examplesTab: "示例",
    engineTitle: "运行引擎",
    securityTitle: "安全边界",
    securityIntro: "开发者模式只放开受控能力。脚本不能访问文件系统、进程、模块加载器、原始数据库、敏感配置、Token、密码或 API Key。",
    runtimeTitle: "执行模型",
    runtimeItems: [
      "脚本由 Goja 执行，并包裹在函数作用域内，因此顶层 return 可以正常结束当前命令。",
      "单次执行是同步模型，默认 8 秒超时；setTimeout/setInterval 只是兼容包装器，会同步运行回调，不创建后台任务。",
      "reply(text) 最多收集 4 段回复；log(text) 最多收集 8 条审计安全日志。",
      "exit(message?) 和 assert(condition, message?) 是正常控制流，不会被记为沙箱错误。",
      "预览模式下 ctx.preview=true，写入类接口只返回 dry_run，不会修改用户数据或发送真实交互。",
    ],
    lifecycleTitle: "推荐调用流程",
    lifecycleItems: [
      "先用 input.* 解析参数，再用 assert()/exit() 做参数和权限守卫。",
      "读取用户数据优先使用 users.current()；跨用户读取或写入必须使用管理员权限。",
      "所有管理员写操作都会走受控字段、last-admin 保护和审计日志。",
      "生产 Bot 指令建议保存为 js:preset:<id>，更新预设后可自动使用最新代码。",
    ],
    functionIntro: "函数按命名空间分组展示。写入类函数会带有“写入”标记；管理员专用函数会显示作用域。",
    typeIntro: "这些类型不是 TypeScript 声明文件，而是沙箱运行时对象结构。字段均为已脱敏快照或受控返回值。",
    configIntro: "config(key) 和 env(key) 都是只读白名单。敏感配置、数据库连接、线路、Token、Secret、密码和 API Key 不会返回。",
    examplesIntro: "示例来自后端结构化文档。中文界面中的说明已本地化；代码可直接复制到开发者模式编辑器或 Bot 指令预设中调整。",
    fields: "字段",
    params: "参数",
    returns: "返回",
    required: "必填",
    optional: "可选",
    defaultValue: "默认",
    example: "示例",
    insert: "载入到编辑器",
    mutates: "写入",
    scope: "作用域",
    blockedTokens: "静态阻止标记",
    riskTokens: "允许但高风险标记",
    noMatches: "没有匹配的条目",
    configKeys: "配置键",
    envKeys: "环境变量键",
    bindings: "自动注入对象",
    nativeObjects: "原生 JS 对象",
    namespaces: "命名空间",
    allCategories: "全部分类",
  },
};

const categoryText: Record<TextLocale, Record<string, string>> = {
  "zh-Hans": {
    context: "上下文",
    user: "用户对象",
    constants: "常量",
    output: "输出",
    control: "控制流",
    auth: "鉴权",
    users: "用户数据",
    network: "网络",
    runtime: "运行时兼容",
    config: "配置",
    input: "参数解析",
    db: "数据库",
    admin: "管理员",
    system: "系统",
    text: "文本工具",
    arrays: "数组工具",
    time: "时间工具",
    format: "格式化",
    interactions: "Telegram 交互",
    native: "原生对象",
  },
};

const scopeText: Record<TextLocale, Record<string, string>> = {
  "zh-Hans": {
    admin_only: "仅管理员",
    current_user_only: "仅当前用户",
    current_chat_owner_only: "仅当前会话发起者",
  },
};

const zhHansDescriptions: Record<string, string> = {
  "ctx.private_chat": "当前命令是否来自私聊。群聊中建议只做只读输出，涉及写操作时必须再做管理员鉴权。",
  "ctx.command_time": "命令进入沙箱时的 Unix 秒级时间戳，可用于记录或格式化执行时间。",
  "ctx.preview": "是否来自后台预览。预览模式下写入类接口只返回 dry_run，不会真实修改数据。",
  "ctx.command": "标准化后的命令名称，例如 /hello。",
  command: "自动注入的命令触发对象，包含命令名、参数数组、参数文本、私聊状态、预览状态等非敏感信息。",
  input: "更方便的输入解析对象，提供 text、first、rest、count，以及 arg、has、flag、named 等参数解析函数。",
  args: "命令参数数组，不包含命令本身。例如 /tool ping now 会得到 [\"ping\", \"now\"]。",
  user: "当前 Telegram 绑定的 Twilight 用户脱敏快照。可包含邮箱和 Telegram 用户名/ID 等联系信息，但不会包含密码哈希、Token、API Key 明文或 Emby 内部 ID。",
  me: "user 的快捷别名，适合在短脚本中读取当前绑定用户信息。",
  "constants.roles": "角色常量：admin=0、user=1、whitelist=2。",
  roles: "constants.roles 的快捷别名，包含 admin、user、whitelist。",
  "constants.limits": "运行期收集限制，例如 reply/log 的最大条数。",
  "reply(text)": "追加一段回复文本。最多收集 4 段，最终用换行合并发送；发送前会截断并脱敏。",
  "exit(text)": "正常提前结束当前脚本。传入文本时会先追加一段回复，不会被视为沙箱错误。",
  "assert(condition, text)": "条件为真时继续执行；条件为假时追加提示并正常退出。适合做参数校验和权限守卫。",
  "log(text)": "追加一条本次执行日志。最多 8 条，敏感内容会截断和脱敏；不要主动写入密钥。",
  "auth(role)": "检查当前绑定用户是否满足角色要求。支持 admin、whitelist、user 或数字角色。",
  "authAdmin()": "管理员快捷鉴权函数。当前 Telegram 绑定用户为管理员时返回 true。",
  "getUser(uid)": "按精确 UID 读取脱敏用户快照。普通用户只能读取自己，跨用户读取必须是管理员。",
  "fetch(url, options)": "高风险同步兼容函数。仅允许公开 HTTP(S) 的 GET/POST/HEAD，阻断 localhost、内网、链路本地目标、跳转和凭据，并限制响应体长度。",
  "setTimeout(fn, ms)": "兼容包装器，会在当前执行窗口内同步执行回调，不创建异步任务。",
  "setInterval(fn, ms)": "兼容包装器，会同步执行一次回调，不创建重复异步任务。",
  "config(key)": "读取白名单内的非敏感配置。未允许或敏感键返回空字符串并写入沙箱日志。",
  "env(key)": "读取白名单内的非敏感 TWILIGHT_* 环境变量。未允许或敏感键返回空字符串并写入沙箱日志。",
  "input.arg(index, fallback)": "按从 0 开始的下标读取一个参数；不存在时返回 fallback。",
  "input.has(index)": "判断指定位置参数是否存在且非空。",
  "input.flag(name)": "判断是否出现 --name 或 -name 标记。",
  "input.named(name, fallback)": "读取 --name=value、-name=value、--name value 或 -name value 形式的命名参数。",
  "db.schema()": "返回受控数据库集合结构和允许字段，不暴露原始 state。",
  "db.collections()": "返回 JS 沙箱允许查看的受控集合名。",
  "db.count(name)": "返回允许集合的计数；管理员专属集合对非管理员返回 -1。",
  "db.currentUser()": "返回与 users.current() 相同的当前用户脱敏快照。",
  "db.getUser(uid)": "按精确 UID 查询脱敏用户快照，权限规则与 getUser(uid) 相同。",
  "db.findUsers(query, limit)": "管理员专用：按 UID、用户名、邮箱、Telegram 用户名/ID 或 Emby 用户名搜索用户，最多返回 50 条脱敏快照。",
  "db.listUsers(options)": "列出用户。普通用户只能看到自己；管理员可使用 limit、offset、role、active 分页和筛选。",
  "db.listRegcodes(options)": "管理员专用：返回脱敏注册码快照，不含任何用户密钥。字段见 db.schema().regcodes.fields。",
  "db.listMediaRequests(options)": "返回求片快照。管理员可看全部；普通用户只能看到自己的求片记录。",
  "db.listAnnouncements(options)": "返回任意用户可见的公告快照，不含正文内容。",
  "db.listTickets(options)": "返回工单快照。管理员可看全部；普通用户只能看到自己的工单。工单正文不包含在内。",
  "db.listPresets(options)": "管理员专用：返回开发者 JS 预设的元数据。不含代码正文，只暴露 code_length。",
  "db.updateCurrentUser(patch)": "仅允许修改当前绑定用户的登录通知偏好；预览模式返回 dry_run。",
  "db.updateUser(uid, patch)": "管理员专用：受控更新用户状态、角色、到期时间和登录通知偏好，运行时写入审计日志。",
  "users.current()": "返回当前 Telegram 绑定用户的脱敏快照。",
  "users.describe()": "users.current() 的可读别名。",
  "users.get(uid)": "getUser(uid) 的命名空间形式，按精确 UID 返回脱敏快照或 null。",
  "users.byUID(uid)": "users.get(uid) 的别名。",
  "users.search(query, limit)": "管理员专用：按 UID、用户名、邮箱、Telegram 用户名/ID 或 Emby 用户名搜索用户。",
  "users.list(options)": "列出用户。普通用户仅返回自己；管理员可分页并按角色或启停状态筛选。",
  "users.hasRole(role)": "按 auth(role) 相同规则检查当前用户角色。",
  "users.requireActive()": "仅当前 Telegram 已绑定本地用户且 Web 账号启用时返回 true。",
  "users.setLoginNotify(options)": "修改当前绑定用户的登录通知偏好，只接受 telegram/email 布尔字段。",
  "users.setActive(uid, active)": "管理员专用：启用或停用 Web 账号，并保留最后一个启用管理员保护。",
  "users.setRole(uid, role)": "管理员专用：修改用户角色，支持 roles 或 constants.roles 中的角色常量。",
  "users.setExpiry(uid, expiredAt)": "管理员专用：修改用户到期时间，Unix 秒时间戳，-1 表示永久。",
  "users.update(uid, patch)": "管理员专用：组合式受控更新，支持 active、role、expired_at 和登录通知字段。",
  "admin.ok()": "当前 Telegram 绑定用户是管理员时返回 true。",
  "admin.ensure()": "管理员守卫函数；非管理员时写入沙箱日志并返回 false。",
  "admin.searchUsers(query, limit)": "users.search 的管理员快捷形式。",
  "admin.listUsers(options)": "users.list 的管理员快捷形式。",
  "admin.updateUser(uid, patch)": "users.update 的管理员快捷形式，写操作会写入审计日志。",
  "admin.setActive(uid, active)": "users.setActive 的管理员快捷形式。",
  "admin.setRole(uid, role)": "users.setRole 的管理员快捷形式。",
  "admin.setExpiry(uid, expiredAt)": "users.setExpiry 的管理员快捷形式。",
  "admin.stats()": "返回 system.stats() 摘要；管理员会看到额外管理计数。",
  "system.info()": "读取安全的系统元信息、功能开关和限制值，不返回原始配置密钥或敏感配置。",
  "system.feature(key)": "读取一个安全的布尔功能开关，例如 email_enabled 或 signin_enabled。",
  "system.stats()": "读取安全聚合统计；管理员会额外获得管理集合计数。",
  "text.truncate(value, max)": "按最大字符数截断文本。",
  "text.joinLines(values)": "把数组连接为多行文本。",
  "text.escape(value)": "转义基础 HTML 敏感字符，适合纯文本输出。",
  "text.numberLines(values)": "把数组转换为 1. / 2. 格式的编号文本。",
  "text.trim(value)": "移除字符串首尾空白。",
  "text.lower(value)": "转换为小写。",
  "text.upper(value)": "转换为大写。",
  "text.contains(value, needle)": "大小写不敏感的包含判断。",
  "text.split(value, separator)": "按分隔符拆分字符串，默认分隔符为空格。",
  "text.maskEmail(email)": "使用后端同款规则脱敏邮箱。",
  "text.template(template, data)": "使用简单对象替换 {key} 占位符，并自动截断和脱敏结果。",
  "arrays.first(values)": "返回数组第一项，没有则返回 undefined。",
  "arrays.last(values)": "返回数组最后一项，没有则返回 undefined。",
  "arrays.compact(values)": "移除 null 和空字符串。",
  "arrays.unique(values)": "按首次出现顺序去重字符串数组。",
  "arrays.take(values, count)": "截取数组前 count 项，负数会返回空数组。",
  "arrays.join(values, separator)": "把数组按字符串连接。",
  "arrays.includes(values, value)": "判断数组是否包含指定字符串。",
  "arrays.sortStrings(values)": "返回按字符串排序后的数组副本。",
  "time.now()": "返回当前 Unix 秒级时间戳。",
  "time.formatUnix(ts)": "把 Unix 秒级时间戳格式化为 UTC RFC3339 文本。",
  "time.fromNow(seconds)": "返回从当前时间偏移指定秒数后的 Unix 时间戳。",
  "time.addDays(ts, days)": "给 Unix 时间戳增加指定天数；ts<=0 时使用当前时间。",
  "time.duration(seconds)": "将秒数格式化为后端统一的时长文本。",
  "format.bool(value, yes, no)": "使用自定义文字格式化布尔值。",
  "format.role(role)": "把数字角色格式化为角色名称。",
  "format.date(ts)": "把 Unix 时间戳格式化为 UTC RFC3339；永久到期值显示到期标签。",
  "format.expiry(expiredAt)": "使用后端同款规则格式化用户到期状态。",
  "format.duration(seconds)": "格式化秒数。",
  "format.user(user)": "把受控用户快照格式化为紧凑的一行摘要。",
  "format.json(value)": "返回有长度限制的字符串表示；结构化 JSON 建议使用原生 JSON.stringify。",
  "interactions.inline(text, actions)": "发送 Telegram inline keyboard。按钮只保存静态 answer/edit/reply 动作，不会点击后再次运行 JS。",
  "interactions.waitText(options)": "等待同一 Telegram 用户在 1-60 秒内发送下一条非命令文本，并按限制截断、编号或回复。",
  Object: "Goja 提供的原生 JavaScript Object。",
  Array: "Goja 提供的原生 JavaScript Array。常见输出处理优先使用 arrays.*。",
  JSON: "原生 JSON parse/stringify 支持。",
  Math: "原生 Math 工具。",
  Date: "原生 Date 支持。命令输出建议优先使用 time.now/time.formatUnix。",
  "Function / eval": "Goja 兼容能力，风险较高，仅建议在管理员审查后的预设中使用。",
  globalThis: "绑定到 Goja 全局对象；不会提供浏览器或 Node.js 全局对象。",
  "String / Number / Boolean": "原生基础类型包装与原型方法。",
};


const descriptions: Record<TextLocale, Record<string, string>> = {
  "zh-Hans": zhHansDescriptions,
};

const paramDescriptions: Record<TextLocale, Record<string, string>> = {
  "zh-Hans": {
    text: "要发送或展示的文本。发送前会按后端限制截断并脱敏。",
    condition: "用于判断是否继续执行的值；真值继续，假值触发提前退出。",
    role: "角色名或角色 ID，例如 admin/0、user/1、whitelist/2。",
    uid: "精确的 Twilight 用户 UID。",
    url: "公开 http/https 地址；localhost、内网、链路本地地址和非 HTTP 协议会被阻断。",
    key: "白名单允许读取的配置键、环境变量键或功能开关键。",
    index: "从 0 开始的参数下标。",
    fallback: "目标参数不存在时返回的备用值。",
    name: "参数名、选项名、集合名或标记名，可带或不带前导短横线。",
    query: "搜索文本。管理员可匹配 UID、用户名、邮箱、Telegram 用户名/ID 或 Emby 用户名。",
    limit: "最多返回条数；后端会按安全上限截断。",
    options: "选项对象，只读取文档列出的允许字段。",
    patch: "受控更新对象，只接受文档列出的允许字段。",
    active: "新的 Web 账号启用状态。",
    expiredAt: "Unix 秒级到期时间；-1 表示永久。",
    value: "任意可转为字符串或布尔值的值。",
    values: "数组或可转换为数组的输入。",
    max: "最大字符数。",
    needle: "要查找的文本。",
    separator: "分隔符。",
    email: "邮箱地址；展示前会按后端规则脱敏。",
    template: "包含 {key} 占位符的模板字符串。",
    data: "用于替换占位符的简单对象。",
    count: "要截取的条数。",
    ts: "Unix 秒级时间戳。",
    days: "要增加的天数；负数表示向前调整。",
    seconds: "秒数，可用于等待窗口、偏移时间或时长格式化。",
    user: "来自 users.current/list/search/get 的脱敏用户对象。",
    actions: "按钮定义数组。callback 只执行预设 answer/edit/reply，不会再次运行 JS。",
    fn: "回调函数；会在同一次沙箱执行中立即同步运行。",
    ms: "请求的延迟或间隔毫秒数；仅记录日志，不创建异步任务。",
    yes: "值为真时使用的文本。",
    no: "值为假时使用的文本。",
  },
};

const exampleText: Record<TextLocale, Record<string, { title: string; description: string }>> = {
  "zh-Hans": {
    "command-context": { title: "命令输入上下文", description: "展示用户触发命令时能读取到的所有非敏感字段。" },
    "current-user": { title: "当前用户摘要", description: "返回当前 Telegram 绑定用户的脱敏摘要。" },
    "exit-and-assert": { title: "提前退出与断言守卫", description: "使用 exit/assert 做参数校验，正常结束脚本而不产生运行错误。" },
    "db-summary": { title: "受控数据库摘要", description: "查看允许的集合结构和计数，不接触原始 state。" },
    "admin-get-user": { title: "管理员精确 UID 查询", description: "管理员按 UID 读取用户脱敏快照；普通用户不能跨用户读取。" },
    "login-notify": { title: "开启登录通知", description: "修改当前绑定用户的 Telegram 登录通知；预览模式只返回 dry_run。" },
    "db-update-current-user": { title: "当前用户受控写入", description: "只更新当前用户允许的通知字段。" },
    "admin-search-users": { title: "管理员搜索用户", description: "按 UID、用户名、邮箱、Telegram 或 Emby 用户名搜索用户。" },
    "admin-update-user": { title: "管理员受控更新用户", description: "更新允许字段；运行时写入审计日志。" },
    "system-info": { title: "系统功能开关", description: "读取安全的系统元信息和功能开关。" },
    "convenience-admin-lookup": { title: "便捷管理员查询", description: "组合 input、admin 和 format 快捷函数。" },
    "echo-arguments": { title: "回显参数和标记", description: "解析位置参数、布尔标记和命名选项。" },
    "template-self-summary": { title: "模板化当前用户摘要", description: "使用 text.template 生成可读回复。" },
    "self-email-status": { title: "当前用户邮箱状态", description: "展示邮箱、验证状态和登录通知开关。" },
    "system-stats-summary": { title: "系统统计摘要", description: "输出安全聚合计数；管理员可看到额外计数。" },
    "toggle-login-notify-by-flag": { title: "按参数开关登录通知", description: "使用 on/off 或 flag 更新当前用户通知偏好。" },
    "admin-list-filtered-users": { title: "管理员筛选用户列表", description: "分页列出符合条件的用户并格式化输出。" },
    "admin-set-expiry-days": { title: "管理员按天数设置到期", description: "使用命名参数设置用户到期时间。" },
    "admin-disable-user-with-confirm-flag": { title: "带确认参数禁用用户", description: "要求 --confirm 后才执行状态变更。" },
    "wait-text-note": { title: "等待下一条文本", description: "提示同一用户在限定时间内发送一条普通文本。" },
    "inline-user-menu": { title: "Inline 用户菜单", description: "发送静态按钮菜单，callback 不会再次执行 JS。" },
    "fetch-json-status": { title: "读取公开 JSON 状态", description: "使用受限 fetch 获取公开 HTTP(S) JSON 并处理失败。" },
    "complex-admin-audit-summary": { title: "复杂管理员摘要", description: "组合搜索、计数、格式化和有界输出。" },
    "risk-fetch": { title: "高风险兼容 fetch", description: "展示受限同步 fetch 的用法和错误处理。" },
  },
};

const configKeyText: Record<TextLocale, Record<string, string>> = {
  "zh-Hans": {
    "app.name": "站点显示名称。",
    "site.name": "站点显示名称别名。",
    "global.server_name": "全局服务器显示名称。",
    "app.version": "当前后端版本。",
    "telegram.enabled": "Telegram Bot 模式是否启用。",
    "global.telegram_mode": "Telegram Bot 模式是否启用。",
    "telegram.force_bind": "是否要求用户绑定 Telegram。",
    "global.force_bind_telegram": "是否要求用户绑定 Telegram。",
    "telegram.require_membership": "是否要求 Telegram 群组成员身份。",
    "telegram.panel_enabled": "Telegram 面板能力是否启用。",
    "telegram.ban_on_leave": "退群封禁模式是否启用。",
    "email.enabled": "邮箱验证功能是否启用。",
    "email.force_bind": "是否强制绑定邮箱。",
    "media_request.enabled": "求片功能是否启用。",
    "signin.enabled": "签到功能是否启用。",
    "ticket.enabled": "工单系统是否启用。",
    "limits.user": "Web 用户容量限制。",
    "limits.emby_user": "Emby 用户容量限制。",
  },
};

const envKeyText: Record<TextLocale, Record<string, string>> = {
  "zh-Hans": {
    TWILIGHT_APP_NAME: "应用名称环境变量，仅当进程环境中设置时有值。",
    TWILIGHT_SERVER_NAME: "站点名称环境变量，仅当进程环境中设置时有值。",
    TWILIGHT_HOST: "后端监听地址。",
    TWILIGHT_PORT: "后端监听端口。",
    TWILIGHT_BASE_URL: "后端公开基址，不包含任何密钥。",
    TWILIGHT_DATABASE_DRIVER: "存储驱动类型，不包含连接串或密码。",
    TWILIGHT_EMAIL_ENABLED: "邮箱功能环境开关。",
    TWILIGHT_TELEGRAM_REQUIRE_GROUP_MEMBERSHIP: "Telegram 群组成员校验开关。",
    TWILIGHT_TELEGRAM_BAN_ON_LEAVE: "退群封禁环境开关。",
    TWILIGHT_MEDIA_REQUEST_ENABLED: "求片功能环境开关。",
  },
};

const typeSections: Record<TextLocale, Array<{ name: string; description: string; fields: string[]; example?: string }>> = {
  "zh-Hans": [
    {
      name: "UserSnapshot",
      description: "用户快照是所有 users.*、db.* 和 getUser(uid) 返回的核心类型。它允许显示账号状态和联系方式，但不会包含密码、Token、API Key 明文或 Emby 内部 ID。",
      fields: ["uid:number", "username:string", "email:string", "email_masked:string", "has_email:boolean", "role:number", "role_name:string", "active:boolean", "expired_at:number|null", "expire_status:string", "has_emby:boolean", "emby_username:string", "email_verified:boolean", "telegram_bound:boolean", "telegram_id:number|null", "telegram_username:string", "notify_on_login_telegram:boolean", "notify_on_login_email:boolean"],
      example: "const me = users.current();\nreply(format.user(me));",
    },
    {
      name: "CommandContext",
      description: "命令上下文描述触发来源和参数。它不暴露 chat ID、message ID 或群组 ID，避免脚本跨会话操作。",
      fields: ["ctx.private_chat:boolean", "ctx.command_time:number", "ctx.preview:boolean", "ctx.command:string", "command.name:string", "command.args:string[]", "command.text:string", "args:string[]"],
    },
    {
      name: "InputHelper",
      description: "input 是对 args 的便捷封装，适合解析位置参数、开关标记和命名选项。",
      fields: ["input.text:string", "input.first:string", "input.rest:string[]", "input.count:number", "input.arg(index,fallback):string", "input.has(index):boolean", "input.flag(name):boolean", "input.named(name,fallback):string"],
      example: "const uid = Number(input.named('uid', 0));\nconst force = input.flag('force');",
    },
    {
      name: "MutationResult",
      description: "写入类接口统一返回结构。预览模式会带 dry_run=true；运行时成功写入会返回更新后的脱敏用户快照并记录审计日志。",
      fields: ["ok:boolean", "dry_run?:boolean", "user?:UserSnapshot", "error?:string"],
    },
    {
      name: "InlineAction",
      description: "inline 按钮动作是静态文本，不会点击后重新运行 JS。callback 绑定同一 chat、message 和 Telegram 用户，并有过期时间。",
      fields: ["text:string", "answer?:string", "edit?:string", "reply?:string"],
    },
    {
      name: "FetchResult",
      description: "fetch 返回受控 HTTP 结果。被阻断的请求会返回 blocked=true；响应体有长度限制并会脱敏。",
      fields: ["ok:boolean", "status?:number", "statusText?:string", "text?:string", "truncated?:boolean", "error?:string", "blocked?:boolean"],
    },
  ],
};

function asTextLocale(locale: Locale): TextLocale {
  // Product locale support is currently Simplified Chinese only.
  return "zh-Hans";
}

function categoryLabel(locale: TextLocale, category: string) {
  return categoryText[locale][category] || category;
}

function scopeLabel(locale: TextLocale, scope?: string) {
  if (!scope) return "";
  return scopeText[locale][scope] || scope;
}

function localizedDescription(locale: TextLocale, row: DeveloperJSDocEntry) {
  return descriptions[locale][row.name] || genericDescription(locale, row);
}

function genericDescription(locale: TextLocale, row: DeveloperJSDocEntry) {
  const category = categoryLabel(locale, row.category);
  if (row.type === "function") return `${category}函数。请按参数表传入受控数据；未列出的全局对象不会被注入。`;
  if (row.type === "object") return `${category}对象。只包含文档列出的受控字段。`;
  return `${category}条目。此能力由沙箱明确注入，未列出的能力不可用。`;
}

function localizedParam(locale: TextLocale, param: DocParam) {
  const direct = paramDescriptions[locale][param.name];
  const root = paramDescriptions[locale][param.name.replace(/^options\./, "")];
  return {
    ...param,
    description: direct || root || "受控参数。请按类型传入，不要包含敏感信息。",
    default: localizeDefault(param.default),
  };
}

function localizeDefault(value?: string) {
  if (!value) return value;
  if (value === "backend default") return "后端默认值";
  if (value === "space") return "空格";
  return value;
}

function localizedEntry(locale: TextLocale, row: DeveloperJSDocEntry): DeveloperJSDocEntry {
  return {
    ...row,
    description: localizedDescription(locale, row),
    params: row.params?.map((param) => localizedParam(locale, param)),
  };
}

function localizedExample(locale: TextLocale, example: DeveloperJSDocs["examples"][number]) {
  return { ...example, ...(exampleText[locale][example.id] || { title: example.id, description: "可直接调整后用于 JS 预设。" }) };
}

function keyRows(locale: TextLocale, keys: string[], kind: "config" | "env"): DeveloperJSDocEntry[] {
  const table = kind === "config" ? configKeyText[locale] : envKeyText[locale];
  return keys.map((name) => ({
    name,
    category: kind,
    type: "key",
    description: table[name] || (kind === "config"
      ? "白名单允许读取的非敏感设置键。"
      : "白名单允许读取的非敏感环境变量键。"),
  }));
}

function matchRow(row: DeveloperJSDocEntry, query: string) {
  if (!query) return true;
  const haystack = [
    row.name,
    row.category,
    row.type,
    row.description,
    row.scope,
    row.returns,
    row.fields?.join(" "),
    row.params?.map((param) => `${param.name} ${param.type} ${param.description}`).join(" "),
  ].filter(Boolean).join(" ").toLowerCase();
  return haystack.includes(query.toLowerCase());
}

function filterRows(rows: DeveloperJSDocEntry[], query: string, category?: string) {
  return rows.filter((row) => (!category || row.category === category) && matchRow(row, query));
}

// returnNote derives a short Chinese explanation for a raw return-type string.
function returnNote(_locale: TextLocale, returns?: string): string {
  if (!returns) return "";
  const r = returns.trim();
  if (/\bok\s*:\s*boolean/.test(r) && /dry_run/.test(r)) return "受控写入结果。ok 表示是否成功，dry_run 代表仅预览未实际变更，error 为失败原因。";
  if (/^void$/.test(r)) return "无返回值。";
  if (/^never$/.test(r)) return "结束当前脚本执行，不会返回。";
  if (/UserSnapshot/.test(r)) {
    const arr = /\[\]/.test(r);
    const nullable = /null/.test(r);
    return arr ? "脱敏用户快照数组。" : nullable ? "脱敏用户快照；找不到或无权限时为 null。" : "脱敏用户快照。";
  }
  if (/Snapshot/.test(r)) return /\[\]/.test(r) ? "脱敏快照数组，永不包含机密。" : "脱敏快照，永不包含机密。";
  if (/^boolean$/.test(r)) return "布尔 true/false 结果。";
  return "";
}

// DocRowsGrouped renders entries grouped by category with a heading and count,
// giving the Functions tab a clearer structure than a flat list when no single
// category is selected.
function DocRowsGrouped({ rows, labels: l, locale, emptyIcon }: { rows: DeveloperJSDocEntry[]; labels: Labels; locale: TextLocale; emptyIcon?: React.ReactNode }) {
  if (rows.length === 0) {
    return (
      <div className="flex min-h-24 items-center justify-center rounded-md border border-dashed bg-muted/20 p-4 text-sm text-muted-foreground">
        {emptyIcon}
        <span className="ml-2">{l.noMatches}</span>
      </div>
    );
  }
  const groups: Array<{ category: string; rows: DeveloperJSDocEntry[] }> = [];
  const index = new Map<string, number>();
  for (const row of rows) {
    let pos = index.get(row.category);
    if (pos === undefined) {
      pos = groups.length;
      index.set(row.category, pos);
      groups.push({ category: row.category, rows: [] });
    }
    groups[pos].rows.push(row);
  }
  groups.sort((a, b) => a.category.localeCompare(b.category));
  return (
    <div className="space-y-4">
      {groups.map((group) => (
        <div key={group.category} className="space-y-2">
          <div className="flex items-center gap-2 border-b pb-1">
            <p className="text-sm font-semibold">{categoryLabel(locale, group.category)}</p>
            <Badge variant="secondary" className="text-[10px]">{group.rows.length}</Badge>
          </div>
          <DocRows rows={group.rows} labels={l} locale={locale} />
        </div>
      ))}
    </div>
  );
}

function DocRows({ rows, labels: l, locale, emptyIcon }: { rows: DeveloperJSDocEntry[]; labels: Labels; locale: TextLocale; emptyIcon?: React.ReactNode }) {
  if (rows.length === 0) {
    return (
      <div className="flex min-h-24 items-center justify-center rounded-md border border-dashed bg-muted/20 p-4 text-sm text-muted-foreground">
        {emptyIcon}
        <span className="ml-2">{l.noMatches}</span>
      </div>
    );
  }
  return (
    <div className="grid gap-3">
      {rows.map((row) => (
        <div key={`${row.category}-${row.name}`} className="rounded-md border bg-muted/20 p-3">
          <div className="flex flex-wrap items-center gap-2">
            <code className="break-all font-mono text-xs">{row.name}</code>
            {row.type ? <Badge variant="secondary" className="text-[10px]">{row.type}</Badge> : null}
            <Badge variant="outline" className="text-[10px]">{categoryLabel(locale, row.category)}</Badge>
            {row.mutates ? <Badge variant="warning" className="text-[10px]">{l.mutates}</Badge> : null}
            {row.scope ? <Badge variant="outline" className="text-[10px]">{scopeLabel(locale, row.scope)}</Badge> : null}
          </div>
          <p className="mt-2 break-words text-xs leading-relaxed text-muted-foreground">{row.description}</p>
          {row.fields?.length ? (
            <div className="mt-2">
              <p className="mb-1 text-[11px] font-medium text-muted-foreground">{l.fields}</p>
              <div className="flex flex-wrap gap-1">
                {row.fields.map((field) => <Badge key={`${row.name}-${field}`} variant="secondary" className="max-w-full break-all text-[10px]">{field}</Badge>)}
              </div>
            </div>
          ) : null}
          {row.params?.length ? (
            <div className="mt-3 space-y-1.5">
              <p className="text-[11px] font-medium text-muted-foreground">{l.params}</p>
              {row.params.map((param) => (
                <div key={`${row.name}-${param.name}`} className="rounded border bg-background/70 p-2 text-[11px]">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <code className="break-all font-mono font-semibold">{param.name}</code>
                    {param.type ? <Badge variant="secondary" className="text-[10px]">{param.type}</Badge> : null}
                    <Badge variant={param.required ? "default" : "outline"} className="text-[10px]">{param.required ? l.required : l.optional}</Badge>
                    {param.default ? <span className="break-all text-muted-foreground">{l.defaultValue}: <code>{param.default}</code></span> : null}
                  </div>
                  <p className="mt-1 break-words text-muted-foreground">{param.description}</p>
                </div>
              ))}
            </div>
          ) : null}
          {row.returns ? (
            <div className="mt-2 rounded border border-dashed bg-background/50 p-2 text-[11px]">
              <div className="flex flex-wrap items-center gap-1.5">
                <span className="font-medium text-muted-foreground">{l.returns}:</span>
                <code className="break-all font-mono">{row.returns}</code>
              </div>
              {returnNote(locale, row.returns) ? (
                <p className="mt-1 break-words text-muted-foreground">{returnNote(locale, row.returns)}</p>
              ) : null}
            </div>
          ) : null}
          {row.example ? (
            <div className="mt-3">
              <p className="mb-1 text-[11px] font-medium text-muted-foreground">{l.example}</p>
              <pre className="max-h-56 overflow-auto whitespace-pre-wrap rounded-md bg-background p-2 text-[11px]">{row.example}</pre>
            </div>
          ) : null}
        </div>
      ))}
    </div>
  );
}

function TypeCards({ locale, labels: l, query }: { locale: TextLocale; labels: Labels; query: string }) {
  const sections = typeSections[locale].filter((section) => {
    if (!query) return true;
    return [section.name, section.description, section.fields.join(" "), section.example].join(" ").toLowerCase().includes(query.toLowerCase());
  });
  return (
    <div className="grid gap-3">
      {sections.map((section) => (
        <div key={section.name} className="rounded-md border bg-muted/20 p-3">
          <div className="flex flex-wrap items-center gap-2">
            <code className="font-mono text-xs">{section.name}</code>
            <Badge variant="secondary" className="text-[10px]">type</Badge>
          </div>
          <p className="mt-2 text-xs leading-relaxed text-muted-foreground">{section.description}</p>
          <div className="mt-3 grid gap-1.5">
            {section.fields.map((field) => {
              const sep = field.indexOf(":");
              const fieldName = sep > 0 ? field.slice(0, sep).trim() : field;
              const fieldType = sep > 0 ? field.slice(sep + 1).trim() : "";
              return (
                <div key={`${section.name}-${field}`} className="flex flex-wrap items-center gap-1.5 rounded border bg-background/70 px-2 py-1 text-[11px]">
                  <code className="break-all font-mono font-semibold">{fieldName}</code>
                  {fieldType ? <Badge variant="secondary" className="max-w-full break-all text-[10px]">{fieldType}</Badge> : null}
                </div>
              );
            })}
          </div>
          {section.example ? <pre className="mt-3 overflow-auto whitespace-pre-wrap rounded-md bg-background p-2 text-[11px]">{section.example}</pre> : null}
        </div>
      ))}
      {sections.length === 0 ? (
        <div className="rounded-md border border-dashed bg-muted/20 p-4 text-center text-sm text-muted-foreground">{l.noMatches}</div>
      ) : null}
    </div>
  );
}

export function DeveloperJSDocsPanel({ className, onInsertSnippet }: DeveloperJSDocsPanelProps) {
  const { locale } = useCopy();
  const textLocale = asTextLocale(locale);
  const l = labels[textLocale];
  const { toast } = useToast();
  const [query, setQuery] = useState("");
  const [category, setCategory] = useState<string>("");

  const loadDocs = useCallback(async (signal?: AbortSignal): Promise<DeveloperJSDocs> => {
    const res = await api.getDeveloperJSDocs(signal);
    if (res.success && res.data) return res.data;
    throw new Error(res.message || l.loadFailed);
  }, [l.loadFailed]);

  const { data: docs, isLoading: loading, error: loadError } = useAsyncResource(loadDocs, { immediate: true });

  useEffect(() => {
    if (loadError) {
      toast({ title: l.loadFailed, description: loadError, variant: "destructive" });
    }
  }, [l.loadFailed, loadError, toast]);

  const view = useMemo(() => {
    if (!docs) return null;
    const bindings = docs.bindings.map((row) => localizedEntry(textLocale, row));
    const functions = docs.functions.map((row) => localizedEntry(textLocale, row));
    const namespaces = docs.namespaces.map((row) => localizedEntry(textLocale, row));
    const nativeObjects = docs.native_objects.map((row) => localizedEntry(textLocale, row));
    const configKeys = keyRows(textLocale, docs.config_keys, "config");
    const envKeys = keyRows(textLocale, docs.env_keys, "env");
    const categories = Array.from(new Set(functions.map((row) => row.category))).sort();
    return {
      engine: docs.engine,
      bindings,
      functions,
      namespaces,
      nativeObjects,
      configKeys,
      envKeys,
      examples: docs.examples.map((example) => localizedExample(textLocale, example)),
      blockedTokens: docs.blocked_tokens,
      riskTokens: docs.risk_tokens || [],
      categories,
    };
  }, [docs, textLocale]);

  const searchedBindings = view ? filterRows(view.bindings, query) : [];
  const searchedFunctions = view ? filterRows(view.functions, query, category || undefined) : [];
  const searchedNamespaces = view ? filterRows(view.namespaces, query) : [];
  const searchedNative = view ? filterRows(view.nativeObjects, query) : [];
  const searchedConfig = view ? filterRows(view.configKeys, query) : [];
  const searchedEnv = view ? filterRows(view.envKeys, query) : [];
  const searchedExamples = view ? view.examples.filter((example) => {
    if (!query) return true;
    return [example.id, example.title, example.description, example.code].join(" ").toLowerCase().includes(query.toLowerCase());
  }) : [];

  return (
    <Card className={cn(className)}>
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          <BookOpen className="h-5 w-5" />
          {l.title}
        </CardTitle>
        <CardDescription>{l.description}</CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        <div className="relative">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
          <Input
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder={l.searchPlaceholder}
            className="pl-9"
          />
        </div>

        {loading && !view ? (
          <div className="flex items-center gap-2 rounded-md border bg-muted/20 p-4 text-sm text-muted-foreground">
            <Loader2 className="h-4 w-4 animate-spin" />
            {l.loading}
          </div>
        ) : view ? (
          <Tabs defaultValue="overview" className="space-y-4">
            <div className="custom-scrollbar overflow-x-auto overscroll-x-contain pb-1">
            <TabsList className="stable-tabs grid h-auto min-w-[34rem] grid-cols-2 md:grid-cols-3 xl:grid-cols-6 xl:min-w-0">
              <TabsTrigger value="overview">{l.overviewTab}</TabsTrigger>
              <TabsTrigger value="context">{l.contextTab}</TabsTrigger>
              <TabsTrigger value="functions">{l.functionsTab}</TabsTrigger>
              <TabsTrigger value="types">{l.typesTab}</TabsTrigger>
              <TabsTrigger value="config">{l.configTab}</TabsTrigger>
              <TabsTrigger value="examples">{l.examplesTab}</TabsTrigger>
            </TabsList>
            </div>

            <TabsContent value="overview" className="space-y-4">
              <div className="grid gap-3 lg:grid-cols-2">
                <div className="rounded-md border bg-muted/20 p-4">
                  <div className="flex flex-wrap items-center gap-2">
                    <TerminalSquare className="h-4 w-4" />
                    <p className="font-medium">{l.engineTitle}</p>
                    <Badge variant="secondary">{view.engine.name}</Badge>
                    <Badge variant="outline">{view.engine.timeout_ms}ms</Badge>
                  </div>
                  <p className="mt-2 text-sm text-muted-foreground">
                    {"Telegram 自定义 JS 指令使用的进程内 Go JavaScript 引擎。"}
                  </p>
                  <code className="mt-2 block break-words text-[11px] text-muted-foreground">
                    {view.engine.module}@{view.engine.version}
                  </code>
                </div>
                <div className="rounded-md border bg-muted/20 p-4">
                  <div className="flex items-center gap-2">
                    <ShieldCheck className="h-4 w-4" />
                    <p className="font-medium">{l.securityTitle}</p>
                  </div>
                  <p className="mt-2 text-sm leading-relaxed text-muted-foreground">{l.securityIntro}</p>
                </div>
              </div>

              <div className="grid gap-3 lg:grid-cols-2">
                <div className="rounded-md border bg-muted/20 p-4">
                  <p className="font-medium">{l.runtimeTitle}</p>
                  <ul className="mt-2 list-inside list-disc space-y-1 text-sm text-muted-foreground">
                    {l.runtimeItems.map((item) => <li key={item}>{item}</li>)}
                  </ul>
                </div>
                <div className="rounded-md border bg-muted/20 p-4">
                  <p className="font-medium">{l.lifecycleTitle}</p>
                  <ul className="mt-2 list-inside list-disc space-y-1 text-sm text-muted-foreground">
                    {l.lifecycleItems.map((item) => <li key={item}>{item}</li>)}
                  </ul>
                </div>
              </div>

              <div className="grid gap-3 lg:grid-cols-2">
                <div className="rounded-md border bg-muted/20 p-3">
                  <p className="mb-2 text-xs font-medium">{l.blockedTokens}</p>
                  <div className="flex flex-wrap gap-1">
                    {view.blockedTokens.map((token) => <Badge key={token} variant="outline" className="text-[10px]">{token}</Badge>)}
                  </div>
                </div>
                <div className="rounded-md border border-amber-500/30 bg-amber-500/10 p-3">
                  <p className="mb-2 text-xs font-medium">{l.riskTokens}</p>
                  <div className="flex flex-wrap gap-1">
                    {view.riskTokens.map((token) => <Badge key={token} variant="warning" className="text-[10px]">{token}</Badge>)}
                  </div>
                </div>
              </div>
            </TabsContent>

            <TabsContent value="context" className="space-y-4">
              <div className="rounded-md border bg-muted/20 p-3 text-sm text-muted-foreground">{l.bindings}</div>
              <DocRows rows={searchedBindings} labels={l} locale={textLocale} />
              <div className="rounded-md border bg-muted/20 p-3 text-sm text-muted-foreground">{l.nativeObjects}</div>
              <DocRows rows={searchedNative} labels={l} locale={textLocale} />
            </TabsContent>

            <TabsContent value="functions" className="space-y-4">
              <p className="text-sm text-muted-foreground">{l.functionIntro}</p>
              <div className="custom-scrollbar flex gap-2 overflow-x-auto overscroll-x-contain pb-2">
                <Button type="button" size="sm" variant={category === "" ? "default" : "outline"} onClick={() => setCategory("")}>
                  {l.allCategories}
                </Button>
                {view.categories.map((item) => (
                  <Button key={item} type="button" size="sm" variant={category === item ? "default" : "outline"} onClick={() => setCategory(item)}>
                    {categoryLabel(textLocale, item)}
                  </Button>
                ))}
              </div>
              {category === "" ? (
                <DocRowsGrouped rows={searchedFunctions} labels={l} locale={textLocale} emptyIcon={<Code2 className="h-4 w-4" />} />
              ) : (
                <DocRows rows={searchedFunctions} labels={l} locale={textLocale} emptyIcon={<Code2 className="h-4 w-4" />} />
              )}
              <div className="rounded-md border bg-muted/20 p-3 text-sm text-muted-foreground">{l.namespaces}</div>
              <DocRows rows={searchedNamespaces} labels={l} locale={textLocale} />
            </TabsContent>

            <TabsContent value="types" className="space-y-4">
              <p className="text-sm text-muted-foreground">{l.typeIntro}</p>
              <TypeCards locale={textLocale} labels={l} query={query} />
            </TabsContent>

            <TabsContent value="config" className="space-y-4">
              <p className="text-sm text-muted-foreground">{l.configIntro}</p>
              <div className="rounded-md border bg-muted/20 p-3 text-sm font-medium">{l.configKeys}</div>
              <DocRows rows={searchedConfig} labels={l} locale={textLocale} emptyIcon={<Database className="h-4 w-4" />} />
              <div className="rounded-md border bg-muted/20 p-3 text-sm font-medium">{l.envKeys}</div>
              <DocRows rows={searchedEnv} labels={l} locale={textLocale} emptyIcon={<Database className="h-4 w-4" />} />
            </TabsContent>

            <TabsContent value="examples" className="space-y-4">
              <p className="text-sm text-muted-foreground">{l.examplesIntro}</p>
              <div className="grid gap-3 lg:grid-cols-2">
                {searchedExamples.map((example) => (
                  <div key={example.id} className="rounded-md border bg-muted/20 p-3">
                    <div className="flex flex-wrap items-center gap-2">
                      <p className="text-sm font-medium">{example.title}</p>
                      <Badge variant="outline" className="text-[10px]">{example.id}</Badge>
                    </div>
                    <p className="mt-1 text-xs leading-relaxed text-muted-foreground">{example.description}</p>
                    <pre className="custom-scrollbar mt-2 max-h-[min(32dvh,18rem)] overflow-auto overscroll-contain whitespace-pre-wrap rounded-md bg-background p-2 text-[11px]">{example.code}</pre>
                    {onInsertSnippet ? (
                      <Button type="button" variant="outline" size="sm" className="mt-2" onClick={() => onInsertSnippet(`\n${example.code}\n`)}>
                        {l.insert}
                      </Button>
                    ) : null}
                  </div>
                ))}
              </div>
              {searchedExamples.length === 0 ? <div className="rounded-md border border-dashed bg-muted/20 p-4 text-center text-sm text-muted-foreground">{l.noMatches}</div> : null}
            </TabsContent>
          </Tabs>
        ) : null}
      </CardContent>
    </Card>
  );
}
