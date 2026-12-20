# Users.au CLI 脚手架

![终端打开系统浏览器完成登录](https://docs.users.au/images/integrations/desktop-cli.svg)

这个 Node.js 示例可打开系统浏览器完成登录，也可以在 SSH 或无桌面环境下使用设备码。登录成功后在终端显示用户名称。令牌只在本次进程中使用。

使用 Node.js 24 或更新版本。将 `.env.example` 复制为 `.env`，填写项目的 Issuer 和当前模式的公开 Client ID。

- **浏览器模式**。在 Users.au 创建「桌面 / CLI」应用，登记 `http://127.0.0.1/oauth/callback`，执行 `npm start -- browser`。示例使用系统分配的回环端口和 S256 PKCE。
- **设备码模式**。创建「设备码」应用，换用该应用的 Client ID，执行 `npm start -- device`。在手机或电脑上打开验证地址，输入终端显示的短码并确认。

按 Ctrl+C 可取消。执行 `npm test` 运行本地测试。

[桌面与 CLI 接入指南](https://docs.users.au/zh/integrations/desktop-client) · [设备码接入指南](https://docs.users.au/zh/integrations/device-code) · [English](README.md)
