# 开发与发布

## 运行和构建

使用 Node.js 22.12 或更新版本，在解压后的项目目录执行以下命令。

```sh
npm ci
npm run dev
```

浏览器打开 http://localhost:3000 。如需创建生产版本，先停止开发服务器，然后执行以下命令。

```sh
npm run build
npm start
```

生产服务器默认使用 3000 端口，可用环境变量 PORT 指定其他端口。构建产物位于 dist，其中 index.html 可独立打开。部署到静态站点时一并放置 SM-Board-source.zip 即可使用源码下载功能。

## Cloudflare 部署

[线上应用](https://sm-board.pages.dev/) · [发布记录](https://github.com/XavierGuCN/SM-Board/actions/workflows/pages.yml) · [线上提交号](https://sm-board.pages.dev/version.json)

推送到 `main` 后，GitHub Actions 中的 **Publish SM Board** 会安装锁定的依赖、运行发布验证测试并执行 `npm run build:cloudflare`。工作流把构建后的 HTML 和源码 ZIP 一起发布到 Cloudflare，然后检查线上提交号。打开网站或刷新页面可加载新版本。Cloudflare 的不同节点可能需要约一分钟同步。

应用通过 Cloudflare Pages 提供。Pages Function 使用 GitHub Actions 签发的短期 OIDC 令牌，校验仓库、分支、工作流、提交和构建内容。通过后，两个文件及提交号会写入专用的 Workers KV 绑定 `RELEASES`。这一过程不使用长期 API 密钥。KV 只保存当前应用发布包，不保存用户画布和版本历史。更新失败时保留上一次发布，读取服务不可用时使用 Pages 的静态备用版本。

日常更新只需推送应用代码。发布入口本身单独维护。修改 `cloudflare/` 下的代码后，执行 `node --test scripts/verify-pages.test.mjs` 和 `node scripts/build-edge.mjs`，将 `.edge/_worker.js` 作为 Pages 高级模式入口与静态备用版本一起部署，并保留 KV 绑定。自行部署到别的仓库或域名时，同步调整工作流、发布脚本和入口中的来源校验。

画布和版本历史与浏览器及站点地址关联。迁移到新地址前，在原站点的「版本历史」中选择「备份历史」，在新站点的项目菜单中导入备份。没有保存过版本时，直接导出项目 JSON 后再导入即可。

## 验证

先运行开发或生产服务器，再在另一个终端执行 npm test。测试默认连接本地 3000 端口，可通过 TEST_URL 指定其他地址。若没有系统 Chromium，先运行 npx playwright install chromium。
