# Kenku Buttons for Obsidian

**Kenku Buttons** is an Obsidian plugin that lets you create interactive buttons in your notes to control [KenkuFM](https://www.kenku.fm/) via its API. With a single click, you can play playlists or soundboards directly from your vault.

## Features

* Add interactive buttons to your notes using a simple Markdown-like syntax
* Play a **playlist** or **soundboard** on KenkuFM by referencing their UUIDs
* Create multiple buttons in a single block
* Customize button labels and actions
* Configure the base URL of your KenkuFM server

## Button Syntax

Use a code block with the language `kenku` to define one or more buttons. Each line creates a new button.

### Single action (one line = one button)

````markdown
```kenku
id=<UUID>,label=My Playlist,action=play,type=playlist
id=<UUID>,label=Funny Sounds,action=play,type=soundboard
```
````

### Multiple actions (one button = several audios)

You can define one button that triggers multiple Kenku actions in sequence by using `mood` (or `actions`) with an array. In `mood` items, `action` defaults to `play` (so you can omit it).

- `mood` is optional.
- When `mood` is provided, it is used as the action list and the top-level `id`, `action`, and `type` parameters are not used (use `label` at top level for the button text).
- When `mood` is provided, the button first stops all currently playing Kenku audio (playlist + soundboard sounds), then runs the listed actions in order.

````markdown
```kenku
label=Scene,mood=[{id:"<UUID>",type:"playlist"},{id:"<UUID>",type:"soundboard"}]
```
````

This creates a single "Scene" button that stops all current audio first, then runs the listed mood actions (defaulting to `play` unless you set `action`).

### Example

````markdown
```kenku
id=123e4567-e89b-12d3-a456-426614174000,label=Epic Music,action=play,type=playlist
label=Battle,mood=[{id:"123e4567-e89b-12d3-a456-426614174000",type:"playlist"},{id:"abcdefab-cdef-abcd-efab-cdefabcdefab",type:"soundboard"}]
```
````

The first line renders one button. The second line renders one button that launches multiple audios.

## Settings

In the plugin settings, you can configure the **base URL** of your KenkuFM server (e.g., `http://localhost:3333`).

## Supported Parameters

### Single-action button

| Parameter | Required           | Description                                            |
| --------- | ------------------ | ------------------------------------------------------ |
| `id`      | ✅                 | UUID of the playlist or soundboard to control          |
| `label`   | optional (default: `Music`) | Text shown on the button                        |
| `action`  | optional (default: `play`)  | Action to perform (`play` or `stop`)            |
| `type`    | optional (default: `playlist`) | Type of item (`playlist` or `soundboard`)    |

### Multi-action button

| Parameter | Required | Description |
| --- | --- | --- |
| `label` | optional (default: `Play`) | Text shown on the button |
| `mood` (or `actions`) | ✅ | Array of action objects: `{id:"...", type:"playlist"\|"soundboard", action?:"play"\|"stop"}` (`action` defaults to `play`) |

`mood` is optional overall (use single-action format when you don't need it). When `mood` is present, top-level `id`, `action`, and `type` are ignored/excluded.

## Manually installing the plugin

Copy over `main.js`, `styles.css`, `manifest.json` to your vault `VaultFolder/.obsidian/plugins/obsidian-kenku-plugin/`.

## Development

### Getting started

- Clone this repo.
- Make sure your NodeJS is at least v16 (`node --version`).
- `npm i` or `yarn` to install dependencies.
- `npm run dev` to start compilation in watch mode.

### Building the plugin

```bash
npm run build
```

### Releasing a new version

This plugin uses an automated GitHub workflow to create releases. To release a new version:

1. **Update the version** using npm (this updates `package.json`, `manifest.json`, and `versions.json`):
   ```bash
   npm version patch  # for bug fixes (1.0.0 -> 1.0.1)
   npm version minor  # for new features (1.0.0 -> 1.1.0)
   npm version major  # for breaking changes (1.0.0 -> 2.0.0)
   ```

2. **Commit the version changes**:
   ```bash
   git commit -m "Release version X.Y.Z"
   ```

3. **Push the commit and tags**:
   ```bash
   git push && git push --tags
   ```

4. **GitHub Actions will automatically**:
   - Build the plugin
   - Verify the version matches the tag
   - Create a GitHub release
   - Upload `main.js`, `manifest.json`, and `styles.css` as release assets
   - Generate release notes from commit history

You can then download the release assets and install them manually.

## License

The MIT License (MIT)

See [LICENSE](./LICENSE) to see the full text.
