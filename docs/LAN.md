# Running ContentSkills on a server in your home or office

For one person who wants ContentSkills on an always-on computer on their own network (a home server, a NAS, a mini
PC) and to use it from their laptop: the web app at `http://<server>:3000`, their agent connected to
`http://<server>:4100/mcp`.

It is the same one-person mode as `npm start` on your own computer, in one container: the web app, the API, the
agent server, the preview and the video maker, with the database and your files in one folder (`.data/`). There are
no accounts. For a service with accounts for many people, see [DEPLOYING.md](DEPLOYING.md) ("How this differs from
the hosted service", below).

## Read this first: there is no sign-in

On your own computer, ContentSkills only answers that computer. On a server it answers **anyone who can reach its
ports**: whoever opens `http://<server>:3000` can see, change and delete your videos, and any agent pointed at
`http://<server>:4100/mcp` can use it, with no key. The web app's scripts carry the token it calls the API with, so
anyone who can open the page has it.

So:

- Run it only on a network you trust. Never forward its ports from your router or expose them to the internet.
- If guests or devices you do not trust share the network, close the four ports to everything but your own computers
  with the server's firewall (for example `ufw allow from 192.168.1.20 to any port 3000:4200 proto tcp`), or put it on
  a network of its own.
- A password in front of the web app (Coolify's basic auth, a reverse proxy) is not enough on its own: the API, the
  preview and the agent server are on their own ports, and an agent cannot get past a password page. The firewall is
  what keeps people out.

What it still refuses: a request that names the server by anything other than `localhost` or the one name you give it
(`PUBLIC_HOST`). That keeps a web page on some other site from using your ContentSkills through your browser (DNS
rebinding). It is why you choose one name and use that name everywhere.

## What you need

- A server on your network with Docker (Coolify installs it), 4 CPU cores or more and 8 GB of memory or more. Videos
  are made on the CPU: more cores, faster videos. The image is checked on x86-64; ARM64 builds the same way but some
  Python packages are compiled during the build there, which takes longer.
- About 10 GB of disk for the image, plus room for your videos.
- **One name for the server** that every computer on your network resolves: its hostname (`media-box.lan`, from your
  router's DNS or mDNS) or a fixed IP address (`192.168.1.50`; reserve it in your router so it does not change). This
  is `PUBLIC_HOST` below. Every link ContentSkills writes uses it, and it is built into the web app, so changing it
  later means building again.

## With Coolify

1. **Get the code into a repository Coolify can read.** Push this branch to your own fork (Coolify cannot build from
   your laptop), or use a public repository URL.
2. In Coolify: **New resource → Public repository** (or Private, through your GitHub App) → the repository URL and the
   branch (`lan-coolify-deploy`, or `main` once it is merged).
3. **Build pack: Docker Compose**, with the compose file at `/docker-compose.yml`. Coolify reads the services, the
   build, the ports and the volume from it.
   - Or **Build pack: Dockerfile**, with the Dockerfile at `/packages/local/Dockerfile` and the base directory `/`. You
     then set the build argument, the ports and the volume yourself (steps 4 to 6).
4. **Environment variables**: add `PUBLIC_HOST` with your server's name, for example `media-box.lan`. Tick **Build
   variable** as well, so it is passed to the build: the web app is built with it. (With the Dockerfile build pack,
   it must be both a build variable, for `--build-arg PUBLIC_HOST`, and a runtime one.) Optional: `SETUP_FLAGS=--lite`
   for a smaller image (about 1 GB of tools instead of 2.5 GB) that makes videos from a topic or a script but cannot
   edit your own footage.
5. **Ports**: the compose file publishes `3000`, `4000`, `4100` and `4200` on the server. With the Dockerfile build
   pack, set **Ports Exposes** to `3000,4000,4100,4200` and **Ports Mappings** to
   `3000:3000,4000:4000,4100:4100,4200:4200`. They must be published on the same numbers: the links ContentSkills
   writes name these ports. Leave the **Domains** field empty: there is no reverse proxy in front of it, and Coolify's
   proxy would serve only one of the four ports.
6. **Storage**: the compose file makes a volume, `contentskills-data`, at `/app/.data`. With the Dockerfile
   build pack, add a **Volume Mount** with that destination path. This is where your videos, uploads, settings and the
   database live: back it up, and keep it when you redeploy. If you use a folder on the server (a bind mount) instead,
   it must belong to user 1000 (`sudo chown -R 1000:1000 /path/to/folder`).
7. **Deploy.** The first build downloads about 3 GB (the voice, the transcriber, the browser, the theme art and
   sounds) and takes 10 to 30 minutes; later builds reuse what did not change. When the container's health check
   passes (`http://127.0.0.1:4000/health` inside it), it is ready.

## Without Coolify (any server with Docker)

```sh
git clone <your fork> contentskills && cd contentskills
git checkout lan-coolify-deploy
PUBLIC_HOST=media-box.lan docker compose up -d --build
docker compose logs -f     # wait for "ContentSkills is running."
```

Put `PUBLIC_HOST=media-box.lan` in a `.env` file beside `docker-compose.yml` so later `docker compose` commands use it
too.

## On Kubernetes (k3s, Argo CD)

The same image runs as one pod. `.github/workflows/local-image.yml` builds it on every push to `main` of a fork (and
by hand, "Run workflow") for one server, and pushes it to `ghcr.io/<owner>/contentskills-local` as `sha-<short sha>`
and `latest`. Set `PUBLIC_HOST` in that file to your server's address first.

What the pod needs:

- **One replica, and `strategy: Recreate`.** The database is a folder that one process opens; two pods on one volume
  would damage it.
- **Ports** `3000`, `4000`, `4100` and `4200`, each with a `hostPort` of the same number, so `http://<PUBLIC_HOST>:3000`
  on the node reaches it. (A `LoadBalancer` or `NodePort` Service on the same numbers works too; the numbers must match,
  because the links say them.)
- **A volume at `/app/.data`**, a PersistentVolumeClaim (k3s's `local-path` is fine) of a size for your videos. It is
  written as uid 1000: add `securityContext: { fsGroup: 1000 }` to the pod.
- **Environment**: `PUBLIC_HOST` equal to the address the image was built for (the image sets it already) and
  `CONTENTSKILLS_HOST=0.0.0.0` (also set by the image).
- **Probes.** Every request must name the server, so a probe sends `Host: localhost`:

  ```yaml
  readinessProbe:      # the web app starts last: when it answers, everything does
    httpGet: { path: /, port: 3000, httpHeaders: [{ name: Host, value: localhost }] }
    periodSeconds: 10
  livenessProbe:
    httpGet: { path: /health, port: 4000, httpHeaders: [{ name: Host, value: localhost }] }
    periodSeconds: 30
    failureThreshold: 5
  startupProbe:        # the first start copies the pipeline and opens the database: give it minutes
    httpGet: { path: /health, port: 4000, httpHeaders: [{ name: Host, value: localhost }] }
    periodSeconds: 10
    failureThreshold: 60
  ```

- **Resources**: Chrome needs a larger `/dev/shm` than the default 64 MB: mount an `emptyDir` with `medium: Memory`
  (1 GiB) at `/dev/shm`. Ask for 2 CPUs and 4 GiB and allow 8 or more of each: a video uses every core it is given.
- `terminationGracePeriodSeconds: 30`, so the database is closed cleanly on a stop.

## Use it

- **The web app**: open `http://media-box.lan:3000` from any computer on the network. There is nothing to sign in to.
- **Connect Claude Code** from your laptop:

  ```sh
  claude mcp add --transport http contentskills http://media-box.lan:4100/mcp
  ```

  Any other agent: add an MCP server (Streamable HTTP) at `http://media-box.lan:4100/mcp`, with no key. The
  "Connect and settings" page of the web app shows the same address. Check the connection with
  `contentskills_whoami`.

  The `.mcp.json` and the other agent files in this repository point at `localhost`: they are for running it on the
  same computer as the agent. When ContentSkills runs on a server, add the server's address as above instead.

Everything else is as on your own computer: ask your agent for a video, review and approve the storyboard in the web
app, and watch the result there.

## Settings

| Variable | Default | What it does |
| --- | --- | --- |
| `PUBLIC_HOST` | `localhost` | The name other computers reach the server by. Used in every link, and the only name besides `localhost` that is answered. Built into the web app: set it as a build variable too. |
| `CONTENTSKILLS_HOST` | `127.0.0.1` (`0.0.0.0` in the image) | The address every service listens on. |
| `SETUP_FLAGS` | empty | `--lite` at build time for the smaller image. |
| `LFS_REPO` | `blotato/contentskills` | Build time: the GitHub repository the theme art, sounds and videos (kept in Git LFS) are fetched from, when the checkout has only their placeholders. |
| `JOB_TIMEOUT_MINUTES` | `45` | How long one job may run. |
| `LOG_LEVEL` | `warn` | `info` or `debug` for more in the logs. |

The same two settings work with `npm start` on a server without Docker: `CONTENTSKILLS_HOST=0.0.0.0
PUBLIC_HOST=media-box.lan npm start`. Without them `npm start` behaves exactly as before: it listens on `127.0.0.1` and
writes `localhost` links.

## Updating, and when something is wrong

- **Update**: redeploy in Coolify (or `git pull && docker compose up -d --build`; on Kubernetes, the new image tag). The volume, and so your videos,
  stays. A job that was running when the container stopped is marked as failed; start it again.
- **"This image's web app was built for … but PUBLIC_HOST is …"**: the name changed after the build. Make the build
  variable and the runtime one the same and redeploy.
- **The web app opens but sends you to another address, or says 403**: you opened it by a name other than
  `PUBLIC_HOST` (an IP address when you set a hostname, or the other way round). Use the name you set.
- **The page loads but stays empty**: your browser cannot reach port 4000 or 4200 on the server. Check the firewall
  and that all four ports are published.

## How this differs from the hosted service

[DEPLOYING.md](DEPLOYING.md) runs ContentSkills for many people: accounts and sign-in (Supabase Auth), Supabase
Postgres and Storage, Redis for the job queue, and render workers in containers of their own, each behind a reverse
proxy with HTTPS. Agents sign in through OAuth or use an API key, and every person sees only their own projects.

This guide runs the one-person mode in a single container: no accounts, the database and files in one volume, jobs run
in the same process, plain HTTP on your network, and every agent that can reach it is your agent. It is simpler and
needs no outside services, but it is for one person on a trusted network. To serve other people, or anything outside
your network, use the hosted setup.
