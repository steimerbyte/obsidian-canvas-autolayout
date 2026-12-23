// Minimal mock for the "obsidian" module used by the plugin unit tests.

export const notices: string[] = [];

export function resetNotices(): void {
  notices.length = 0;
}

export class Notice {
  message: string;

  constructor(message: unknown) {
    this.message = String(message);
    notices.push(this.message);
  }
}

export interface MockTextControl {
  kind: "text";
  value: string;
  placeholder: string;
  onChange?: (value: string) => unknown;
}

export interface MockToggleControl {
  kind: "toggle";
  value: boolean;
  onChange?: (value: boolean) => unknown;
}

export type MockControl = MockTextControl | MockToggleControl;

export interface MockText {
  setValue(value: string): MockText;
  setPlaceholder(value: string): MockText;
  onChange(cb: (value: string) => unknown): MockText;
}

export interface MockToggle {
  setValue(value: boolean): MockToggle;
  onChange(cb: (value: boolean) => unknown): MockToggle;
}

export const settings: Setting[] = [];

export function resetSettings(): void {
  settings.length = 0;
}

export class Setting {
  name = "";
  desc = "";
  control: MockControl | null = null;

  constructor(_containerEl: unknown) {
    settings.push(this);
  }

  setName(name: string): this {
    this.name = name;
    return this;
  }

  setDesc(desc: string): this {
    this.desc = desc;
    return this;
  }

  addText(cb: (text: MockText) => unknown): this {
    const control: MockTextControl = { kind: "text", value: "", placeholder: "" };
    const text: MockText = {
      setValue(value) {
        control.value = value;
        return text;
      },
      setPlaceholder(value) {
        control.placeholder = value;
        return text;
      },
      onChange(cb) {
        control.onChange = cb;
        return text;
      },
    };
    cb(text);
    this.control = control;
    return this;
  }

  addToggle(cb: (toggle: MockToggle) => unknown): this {
    const control: MockToggleControl = { kind: "toggle", value: false };
    const toggle: MockToggle = {
      setValue(value) {
        control.value = value;
        return toggle;
      },
      onChange(cb) {
        control.onChange = cb;
        return toggle;
      },
    };
    cb(toggle);
    this.control = control;
    return this;
  }
}

export interface MockCommand {
  id: string;
  name: string;
  callback: () => Promise<void>;
}

export class PluginSettingTab {
  app: unknown;
  plugin: unknown;
  containerEl: { empty: () => void };

  constructor(app: unknown, plugin: unknown) {
    this.app = app;
    this.plugin = plugin;
    this.containerEl = { empty() {} };
  }
}

export class Plugin {
  app: unknown;
  manifest: unknown;
  commands: MockCommand[] = [];
  settingTabs: PluginSettingTab[] = [];
  data: unknown = null;

  constructor(app: unknown, manifest: unknown) {
    this.app = app;
    this.manifest = manifest;
  }

  async loadData(): Promise<unknown> {
    return this.data;
  }

  async saveData(data: unknown): Promise<void> {
    this.data = data;
  }

  addCommand(command: MockCommand): MockCommand {
    this.commands.push(command);
    return command;
  }

  addSettingTab(tab: PluginSettingTab): void {
    this.settingTabs.push(tab);
  }
}
