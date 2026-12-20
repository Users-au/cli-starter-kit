# Users.au CLI Starter

![A terminal opens the system browser for sign-in](https://docs.users.au/images/integrations/desktop-cli.svg)

A Node.js CLI that signs in through the system browser or shows a device code for a machine you access remotely. After sign-in it prints the user's profile name. The demo keeps credentials for the duration of the command.

## Run the system-browser flow

1. In the Users.au project, create a **Desktop / CLI** application.
2. Register `http://127.0.0.1/oauth/callback`. The starter listens on an available IPv4 loopback port for each attempt.
3. Use Node.js 24 or later. Copy `.env.example` to `.env`, set the issuer and that application's public Client ID, then run:

   ```sh
   npm start -- browser
   ```

The app opens your system browser, checks the returned state and exchanges the code with S256 PKCE. Press Ctrl+C to cancel.

## Run the device-code flow

Create a **Device code** application in the same project and use that application's Client ID for this mode.

```sh
npm start -- device
```

Open the printed verification link on your phone or computer. Enter the short code, confirm access and return to the terminal. The CLI polls at the server interval, backs off on `slow_down` and exits on denial or expiry.

Run the local verification suite with `npm test`.

[Desktop / CLI guide](https://docs.users.au/integrations/desktop-client) · [Device-code guide](https://docs.users.au/integrations/device-code) · [简体中文](README.zh-CN.md)
