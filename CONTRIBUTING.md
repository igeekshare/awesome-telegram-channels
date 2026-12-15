# 参与维护

本目录关注有持续更新、主题清楚、适合公开分享的中文 Telegram 频道。请一次反馈一个频道。

| 想做的事 | 从哪里开始 | 请提供 |
| --- | --- | --- |
| 推荐频道 | 优先[在 Nodegram 提交](https://nodegram.cc/submit)，遇到困难可[填写推荐表](https://github.com/igeekshare/awesome-telegram-channels/issues/new?template=recommend.yml) | 公开频道链接、主题、适合的读者 |
| 反馈失效 | [填写失效反馈](https://github.com/igeekshare/awesome-telegram-channels/issues/new?template=broken.yml) | Nodegram 详情链接、现象、发现日期 |
| 修改资料 | [填写纠错表](https://github.com/igeekshare/awesome-telegram-channels/issues/new?template=correction.yml) | 详情链接、错误字段、更正建议、可核实的公开依据 |

频道收录和资料更新由 Nodegram 审核。通过审核后，频道仍须符合公开分发条件和当期筛选标准。请勿直接修改两份 README 中的频道或指标，下次更新会重新生成它们。

**注意隐私。** Issue 和提交历史可以被公开检索。请勿提供私密链接、个人联系方式、账户资料、密钥、未公开截图或帖子全文。涉及隐私或权利争议，请使用[官网关于页](https://nodegram.cc/about)的联系方式，私下提供相关页面地址与必要说明。

## 修改生成器或文案

使用 Node.js 22 或更高版本，在项目根目录运行以下命令。测试只用本地合成数据。

```sh
node --test scripts/generate.test.mjs
node scripts/generate.mjs
```

第二条命令读取 [Nodegram 公开目录接口](https://nodegram.cc/api/public/github-directory)。也可用 `node scripts/generate.mjs --preview /path/to/response.json` 在本地预览同一格式的公开快照。预览会显式标记来源，请在发布前用在线模式生成正式版本。

中英文固定文案在 `templates/`。提交修改前请检查两种语言的表格、链接、数据时间与窄屏可读性。只提交你有权提供的原创修改。

<a id="rights"></a>

## 内容与品牌使用说明

- 原创生成器 [generate.mjs](scripts/generate.mjs) 和配套测试 [generate.test.mjs](scripts/generate.test.mjs) 采用 [MIT 许可证](LICENSE)。使用或分发这些代码时请保留版权声明和许可文本。
- MIT 许可范围仅限上述两份代码。README、模板、目录数据、内容编排和品牌素材均不在此授权范围内。
- 频道名称、简介节选、第三方标识与链接目标的权利归各自权利人所有。目录只提供查找入口和必要的公开数据，不替第三方授予转载、改编或分发许可。
- Nodegram 名称与正式标识用于说明目录来源。未经授权，请勿将其用于其他项目的品牌、宣传或暗示官方合作。Telegram 名称与第三方商标归各自权利人所有。
- 频道由第三方运营，内容可能变化。收录不构成对其内容、服务或投资观点的保证。

## For English readers

[Submit a public channel](https://nodegram.cc/submit) or use the linked issue forms to report broken links and corrections. Include the public listing URL and a short explanation. Keep private information out of issues. Contact [Nodegram](https://nodegram.cc/about) privately for rights and privacy matters.

The [MIT License](LICENSE) covers only the original [generator](scripts/generate.mjs) and its [tests](scripts/generate.test.mjs). It does not cover the READMEs, templates, directory data, editorial selection or brand assets. Third-party material and trademarks remain with their respective owners. The Nodegram brand identifies the source of this directory. Its inclusion does not grant permission to use the brand elsewhere.
