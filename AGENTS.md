# 目录维护约定

- 只使用 Node.js 22+ 内置模块。线上唯一数据源为 `https://nodegram.cc/api/public/github-directory`。不连接数据库，不需要私有配置，不向第三方获取频道数据。
- `README.md` 和 `README.en.md` 由同一份公开数据生成。改固定文案请编辑 `templates/`，保留两份文件末尾用于比较规模的注释。不得手工补数、改榜单顺序、拼接未知站点链接或用运行时间替换采集时间。
- 只有公开字段可以进入模板。检查未知字段、大小写重复、跨分类重复、来源域名、Markdown 转义、空数据、规模异常和时间倒退。异常时保留上次有效输出并让进程失败。核实真实缩减或分类调整后，由维护者单独复核更新基线。
- 使用 `node --test scripts/generate.test.mjs` 离线测试，随后运行 `node scripts/generate.mjs`。本地响应文件仅供 `--preview` 使用，勿提交预览、原始响应、临时文件、凭据或调试输出。
- 自动更新只接受本仓库主分支的每日定时和手动触发，只允许提交两份生成文件。保留官方 Action 版本锁定和按步骤使用的短期推送权限。禁止执行来自外部拉取请求的写任务。
- `assets/` 仅放已获准使用的正式品牌素材。MIT 仅适用于 scripts/generate.mjs 和 scripts/generate.test.mjs。请保留许可声明，勿扩大到第三方资料、数据、模板、文案或品牌。
