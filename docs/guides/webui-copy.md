# WebUI 文案资源

WebUI 固定使用简体中文，没有语言选择、浏览器语言检测、语言持久化或多语言运行时。界面文案集中在 `webui/src/copy.json`，由 `webui/src/lib/copy.ts` 读取和处理动态参数。

新增界面文案请放入该资源，并为动态内容使用参数插值。不要增加 locale 配置、语言切换控件或依据 `navigator.language` 改变产品文案。日期和数字格式统一使用 `zh-CN`。
