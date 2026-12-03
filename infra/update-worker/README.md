# Lyrae 更新转发 Worker（`update.lyrae.top`）

本目录是跑在 Cloudflare Workers 上的更新入口转发器。文件本身仍存放在 GitHub Release（`violetsnowl/Lyrae`），Worker 只负责把清单和安装包路径 302 转发过去，不存放任何安装包或密钥。

## 路由规则

| 请求路径 | 行为 | 缓存头 |
|---|---|---|
| `GET / HEAD /latest.yml` | 查最新非草稿 Release（含 prerelease），302 到对应资产 | `no-cache`（查询结果 Worker 内缓存 5 分钟） |
| `GET / HEAD /latest-mac.yml` | 同上 | 同上 |
| `GET / HEAD /latest-linux.yml` | 同上 | 同上 |
| `GET / HEAD /latest.json` | 同上 | 同上 |
| `GET / HEAD /Lyrae-Setup-<x.y.z>.exe(.blockmap)` | 直接解析版本号，302 到 `releases/download/v<x.y.z>/<文件名>` | `public, max-age=31536000, immutable` |
| `GET / HEAD /Lyrae-<x.y.z>-mac-(arm64\|x64).(dmg\|zip)(.blockmap)` | 同上 | 同上 |
| `GET / HEAD /Lyrae-<x.y.z>-linux-(x86_64\|amd64\|x64).AppImage(.blockmap)` | 同上 | 同上 |
| 其它路径 / 非法文件名 | `404 Not Found` | `no-store` |
| 非 `GET` / `HEAD` 方法 | `405 Method Not Allowed` | `no-store` |

> GitHub API 访问出错（非 2xx 或网络异常）时返回 `502`，且不会写入 5 分钟缓存。

## 部署步骤（由仓库管理员本人操作）

前提：已安装 Node.js 与 `wrangler`（或直接用 `npx wrangler`），且域名 `update.lyrae.top` 所在 DNS 已托管在同一个 Cloudflare 账号下。

1. 在本地进入本目录后登录 Cloudflare：
   ```bash
   cd infra/update-worker
   npx wrangler login
   ```
2. （可选，建议）设置 GitHub 只读 Token，避免匿名每小时 60 次 API 限额：
   - 无 Token 也可正常运行（已缓存 5 分钟）；如果需要提高限额，可生成一个无特殊权限的公开仓库只读 Token 并写入 Worker Secret：
   ```bash
   npx wrangler secret put GITHUB_TOKEN
   ```
3. 部署 Worker（`wrangler.toml` 中已配置好 `routes = [{ pattern = "update.lyrae.top", custom_domain = true }]`，Cloudflare 会自动绑定自定义域和证书）：
   ```bash
   npx wrangler deploy
   ```
4. 部署完成后验证（至少已发布过一个非草稿 Release 时应看到 `302` 和 `location:` 指向 GitHub Release 下载地址）：
   ```bash
   curl -I https://update.lyrae.top/latest.json
   ```

## 本地运行单测

```bash
node --test infra/update-worker/test.mjs
```
