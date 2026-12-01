# Free Oracle Cloud setup

Paste this short starter into **Create instance → Basic information → Advanced options → Management → Paste cloud-init script**. Put your read-only GitHub token between the quotes.

```bash
#!/bin/bash
export GITHUB_TOKEN="PASTE_YOUR_TOKEN_HERE"
until curl -fsS -m 10 https://api.github.com >/dev/null; do sleep 15; done
curl -fsSL -H "Authorization: Bearer $GITHUB_TOKEN" -H "Accept: application/vnd.github.raw" https://api.github.com/repos/brianmontross/trading/contents/open-house/deploy/oracle-startup.sh -o /root/setup.sh || { echo "OPENHOUSE SETUP FAILED: could not download - check the GitHub token" > /dev/console; exit 1; }
bash /root/setup.sh
```

It downloads `oracle-startup.sh` from the `main` branch and runs it. Progress and errors appear under the instance's **Actions → Console history**. Look for lines starting with `OPENHOUSE`.

Also needed in Oracle: ingress rules on the subnet's security list for TCP destination ports **80** and **443** (source `0.0.0.0/0`, source port range left empty/All), and a public IPv4 address on the instance.
