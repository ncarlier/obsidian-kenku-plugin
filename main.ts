import { request } from 'http'
import { App, Notice, Plugin, PluginSettingTab, Setting } from 'obsidian'

interface KenkuSettings {
  baseURL: string
}

const DEFAULT_SETTINGS: KenkuSettings = {
  baseURL: 'http://127.0.0.1:3333/v1'
}

interface KenkuAction {
  id: string
  action: 'play' | 'stop'
  type: 'playlist' | 'soundboard'
}

interface KenkuButtonConfig {
  label: string
  actions: KenkuAction[]
  stopPrevious: boolean
}

const validRow = (row: string) => row.length > 0 && !row.startsWith('#')

export default class Kenku extends Plugin {
  settings: KenkuSettings

  async onload() {
    await this.loadSettings()

    this.registerMarkdownCodeBlockProcessor('kenku', (source, el) => {
      const rows = source.split('\n').filter(validRow)
      const baseURL = new URL(this.settings.baseURL)

      rows.forEach((row) => {
        // Single action:
        // action=play|stop, type=soundboard|playlist, id=1234, label=My Sound
        // Multiple actions (mood):
        // label=Scene,mood=[{id:"123",type:"playlist"},{id:"456",type:"soundboard"}]
        // In mood items, action defaults to "play" unless explicitly set.
        const config = this.decodeParameters(row)
        console.debug('creating Kenku button with config:', config)
        if (config.actions.length > 0) {
          this.createButton(el, config, baseURL)
        }
      })
    })

    // This adds a settings tab so the user can configure various aspects of the plugin
    this.addSettingTab(new KenkuSettingTag(this.app, this));
  }

  private createButton(el: HTMLElement, config: KenkuButtonConfig, baseURL: URL) {
    const icon = this.getIcon(config.actions)
    const button = el.createEl('button', {
      text: icon + ' ' + config.label,
      cls: 'kenku-button'
    })
    button.onclick = async () => {
      console.log('Kenku Button Clicked:', config)
      if (config.stopPrevious) {
        await this.stopAllAudio(baseURL)
      }
      for (const action of config.actions) {
        await this.doKenkuRequest(action, baseURL)
      }
    }
  }

  private getIcon(actions: KenkuAction[]): string {
    if (actions.length === 0) return '♫'
    if (actions.every(a => a.action === 'stop')) return '⏹'
    const hasSoundboard = actions.some(a => a.type === 'soundboard')
    const hasPlaylist = actions.some(a => a.type === 'playlist')
    if (hasSoundboard && !hasPlaylist) return '♪'
    return '♫'
  }

  private async stopAllAudio(baseURL: URL): Promise<void> {
    await this.stopPlaylist(baseURL)
    await this.stopAllSoundboardSounds(baseURL)
  }

  private async stopPlaylist(baseURL: URL): Promise<void> {
    // Pause playlist playback (no-op if nothing is playing / endpoint returns non-2xx)
    await this.doKenkuHttp({
      baseURL,
      method: 'PUT',
      path: `${baseURL.pathname}/playlist/playback/pause`,
      silent: true,
    })
  }

  private async stopAllSoundboardSounds(baseURL: URL): Promise<void> {
    const playback = await this.doKenkuHttp<{ sounds?: Array<{ id: string }> }>({
      baseURL,
      method: 'GET',
      path: `${baseURL.pathname}/soundboard/playback`,
      parseJson: true,
      silent: true,
    })
    const sounds = playback?.sounds ?? []
    for (const sound of sounds) {
      if (sound?.id) {
        await this.doKenkuHttp({
          baseURL,
          method: 'PUT',
          path: `${baseURL.pathname}/soundboard/stop`,
          body: { id: sound.id },
          silent: true,
        })
      }
    }
  }

  private doKenkuRequest(params: KenkuAction, baseURL: URL): Promise<void> {
    const { id, action, type } = params
    let act: string = action
    if (type === 'playlist' && action === 'stop') {
      act = 'playback/pause'
    }
    const path = `${baseURL.pathname}/${type}/${act}`
    return this.doKenkuHttp({
      baseURL,
      method: 'PUT',
      path,
      body: { id },
      onSuccess: () => {
        if (action === 'play') {
          new Notice(`Kenku: Playing ${type} ${id}`)
        } else {
          new Notice(`Kenku: Stopped ${type} ${id}`)
        }
      },
      onHttpError: (statusCode) => {
        if (statusCode === 404) {
          new Notice(`Kenku: ${path} not found`)
          return
        }
        new Notice(`Kenku: Error - ${statusCode}`)
      },
    })
  }

  private doKenkuHttp<T = unknown>(opts: {
    baseURL: URL
    method: 'GET' | 'PUT'
    path: string
    body?: unknown
    parseJson?: boolean
    silent?: boolean
    onSuccess?: (data: T | undefined) => void
    onHttpError?: (statusCode: number) => void
  }): Promise<T | undefined> {
    const { baseURL, method, path, body, parseJson, silent, onSuccess, onHttpError } = opts
    const payload = body === undefined ? undefined : JSON.stringify(body)

    return new Promise((resolve) => {
      const req = request({
        method,
        path,
        hostname: baseURL.hostname,
        port: baseURL.port,
        headers: payload ? {
          'Content-Type': 'application/json',
          'Content-Length': Buffer.byteLength(payload),
        } : undefined,
      }, (res) => {
        let data = ''
        res.setEncoding('utf8')
        res.on('data', (chunk) => { data += chunk })
        res.on('end', () => {
          const statusCode = res.statusCode ?? 0
          if (statusCode !== 200 && statusCode !== 204) {
            if (onHttpError) {
              onHttpError(statusCode)
            } else if (!silent) {
              new Notice(`Kenku: Error - ${statusCode}`)
            }
            resolve(undefined)
            return
          }

          let parsed: T | undefined = undefined
          if (parseJson && data.trim().length > 0) {
            try {
              parsed = JSON.parse(data) as T
            } catch (e) {
              console.error('Kenku: failed to parse JSON response', e)
              if (!silent) new Notice('Kenku: Invalid JSON response')
              resolve(undefined)
              return
            }
          }

          if (onSuccess) onSuccess(parsed)
          resolve(parsed)
        })
      })

      req.on('error', (err) => {
        console.error('Kenku Request Error:', err);
        if (!silent) new Notice(`Kenku: Request failed - ${err.message}`);
        resolve(undefined)
      })

      if (payload) req.write(payload)
      req.end()
    })
  }

  private decodeParameters(row: string): KenkuButtonConfig {
    const pairs = this.splitTopLevel(row, ',')
    let label = 'Music'
    let labelSet = false
    const actions: KenkuAction[] = []
    let hasExplicitActions = false

    for (const pair of pairs) {
      const eq = pair.indexOf('=')
      if (eq === -1) continue
      const key = pair.slice(0, eq).trim()
      const value = pair.slice(eq + 1).trim()
      if (!key) continue

      if (key === 'mood' || key === 'ids' || key === 'actions') {
        actions.push(...this.parseActions(value))
        hasExplicitActions = true
      } else if (key === 'label') {
        label = this.unquote(value)
        labelSet = true
      }
    }

    if (!hasExplicitActions) {
      // Backward compatible single-action format:
      // action=play|stop,type=soundboard|playlist,id=1234,label=My Sound
      const single: KenkuAction = { action: 'play', type: 'playlist', id: '' }
      for (const pair of pairs) {
        const eq = pair.indexOf('=')
        if (eq === -1) continue
        const key = pair.slice(0, eq).trim()
        const value = this.unquote(pair.slice(eq + 1).trim())
        switch (key) {
          case 'action':
            single.action = value as 'play' | 'stop'
            break
          case 'type':
            single.type = value as 'playlist' | 'soundboard'
            break
          case 'id':
            single.id = value
            break
          case 'label':
            label = value
            labelSet = true
            break
        }
      }
      if (single.id) actions.push(single)
    } else if (!labelSet) {
      label = actions.length === 1 ? (actions[0].type === 'soundboard' ? 'Sound' : 'Music') : 'Play'
    }

    return { label, actions, stopPrevious: hasExplicitActions }
  }

  private splitTopLevel(input: string, delimiter: string): string[] {
    const parts: string[] = []
    let current = ''
    let depthBrace = 0
    let depthBracket = 0
    let quote: '"' | "'" | null = null

    for (let i = 0; i < input.length; i++) {
      const ch = input[i]
      if (quote) {
        current += ch
        if (ch === '\\' && i + 1 < input.length) {
          current += input[++i]
        } else if (ch === quote) {
          quote = null
        }
        continue
      }
      if (ch === '"' || ch === "'") {
        quote = ch
        current += ch
        continue
      }
      if (ch === '{') depthBrace++
      else if (ch === '}') depthBrace = Math.max(0, depthBrace - 1)
      else if (ch === '[') depthBracket++
      else if (ch === ']') depthBracket = Math.max(0, depthBracket - 1)

      if (ch === delimiter && depthBrace === 0 && depthBracket === 0) {
        parts.push(current)
        current = ''
      } else {
        current += ch
      }
    }
    if (current.length > 0) parts.push(current)
    return parts
  }

  private unquote(value: string): string {
    const v = value.trim()
    if ((v.startsWith('"') && v.endsWith('"')) || (v.startsWith("'") && v.endsWith("'"))) {
      return v.slice(1, -1)
    }
    return v
  }

  private parseActions(value: string): KenkuAction[] {
    const raw = value.trim()
    if (!raw.startsWith('[')) return []

    let parsed: unknown
    try {
      parsed = JSON.parse(raw)
    } catch {
      try {
        // Accept loose object syntax like: [{id:"...",type:"playlist"}] or [{id:"...",action:"play",type:"playlist"}]
        const normalized = raw
          .replace(/([{,]\s*)([A-Za-z_]\w*)\s*:/g, '$1"$2":')
          .replace(/'/g, '"')
        parsed = JSON.parse(normalized)
      } catch (e) {
        console.error('Kenku: failed to parse mood/actions', e)
        new Notice('Kenku: Invalid mood format')
        return []
      }
    }

    if (!Array.isArray(parsed)) return []
    return parsed
      .map((item) => {
        const obj = (item ?? {}) as Record<string, unknown>
        return {
          id: String(obj.id ?? ''),
          // In mood items, default action is "play" (can be overridden explicitly).
          action: (obj.action === 'stop' ? 'stop' : 'play') as 'play' | 'stop',
          type: (obj.type === 'soundboard' ? 'soundboard' : 'playlist') as 'playlist' | 'soundboard',
        }
      })
      .filter((a) => a.id.length > 0)
  }

  onunload() {

  }

  async loadSettings() {
    this.settings = Object.assign({}, DEFAULT_SETTINGS, await this.loadData());
  }

  async saveSettings() {
    await this.saveData(this.settings);
  }
}

class KenkuSettingTag extends PluginSettingTab {
  plugin: Kenku;

  constructor(app: App, plugin: Kenku) {
    super(app, plugin);
    this.plugin = plugin;
  }

  display(): void {
    const { containerEl } = this;

    containerEl.empty();

    new Setting(containerEl)
      .setName('Kenku Setting')
      .setDesc('Set the base URL for the Kenku server')
      .addText(text => text
        .setPlaceholder('http://localhost:3333/v1')
        .setValue(this.plugin.settings.baseURL)
        .onChange(async (value) => {
          this.plugin.settings.baseURL = value;
          await this.plugin.saveSettings();
        }));
  }
}
