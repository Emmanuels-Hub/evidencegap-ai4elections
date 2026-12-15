# Azure web host

`server.js` serves the built web app and forwards `/api/*` to the Firebase backend. Build and package:

```
npm run build -w @evidencegap/web
node deploy/azure/package.mjs        # creates deploy/azure/app.zip (git-ignored)
az webapp deploy -g <resource-group> -n <app-name> --src-path deploy/azure/app.zip --type zip
```
