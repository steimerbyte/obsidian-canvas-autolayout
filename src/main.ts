import { App, Notice, Plugin, PluginSettingTab, Setting } from "obsidian";
import { CanvasHost, applyAutoLayout, getActiveCanvasView } from "./apply";
import {
  DEFAULT_LAYOUT_OPTIONS,
  ResolvedLayoutOptions,
  validateOptions,
} from "./layout";

export type CanvasAutoLayoutSettings = ResolvedLayoutOptions;

const NUMERIC_KEYS = ["targetAspect", "snap", "gap", "layerGap", "padding", "topPad"] as const;
type NumericKey = (typeof NUMERIC_KEYS)[number];

export function sanitizeSettings(raw: unknown): CanvasAutoLayoutSettings {
  const source = raw && typeof raw === "object" ? (raw as Record<string, unknown>) : {};
  const settings: CanvasAutoLayoutSettings = { ...DEFAULT_LAYOUT_OPTIONS };
  for (const key of NUMERIC_KEYS) {
    const value = source[key];
    if (typeof value !== "number" || !Number.isFinite(value)) continue;
    const candidate = { ...settings, [key]: value };
    if (validateOptions(candidate).length === 0) settings[key] = value;
  }
  if (typeof source.preserveBandOrder === "boolean") {
    settings.preserveBandOrder = source.preserveBandOrder;
  }
  return settings;
}

export default class CanvasAutoLayoutPlugin extends Plugin {
  settings: CanvasAutoLayoutSettings = { ...DEFAULT_LAYOUT_OPTIONS };

  async onload(): Promise<void> {
    await this.loadSettings();
    this.addCommand({
      id: "auto-layout-canvas",
      name: "Auto-layout canvas",
      callback: () => this.runAutoLayout(),
    });
    this.addSettingTab(new CanvasAutoLayoutSettingTab(this.app, this));
  }

  async loadSettings(): Promise<void> {
    this.settings = sanitizeSettings(await this.loadData());
  }

  async saveSettings(): Promise<void> {
    await this.saveData(this.settings);
  }

  async runAutoLayout(): Promise<void> {
    const view = getActiveCanvasView(this.app as unknown as CanvasHost);
    if (!view) {
      new Notice("Open a canvas first");
      return;
    }
    try {
      const result = applyAutoLayout(view, this.settings);
      new Notice(result.message);
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      new Notice(`Auto-layout failed: ${message}`);
    }
  }
}

interface NumericSettingSpec {
  key: NumericKey;
  name: string;
  description: string;
}

const NUMERIC_SETTINGS: NumericSettingSpec[] = [
  {
    key: "targetAspect",
    name: "Target aspect ratio",
    description: "Preferred width-to-height ratio for grid columns and subgroup rows (default 5.0).",
  },
  {
    key: "snap",
    name: "Snap grid",
    description: "All positions and group sizes are rounded to multiples of this value (default 20).",
  },
  {
    key: "gap",
    name: "Gap",
    description: "Gap between cards and blocks inside groups (default 40); rounded up to the snap grid.",
  },
  {
    key: "layerGap",
    name: "Layer gap",
    description: "Vertical gap between top-level bands (default 120); rounded up to the snap grid.",
  },
  {
    key: "padding",
    name: "Padding",
    description: "Group padding on the left, right and bottom (default 40); rounded up to the snap grid.",
  },
  {
    key: "topPad",
    name: "Top padding",
    description: "Space reserved for the group label above the content (default 70); rounded up to the snap grid.",
  },
];

export class CanvasAutoLayoutSettingTab extends PluginSettingTab {
  plugin: CanvasAutoLayoutPlugin;

  constructor(app: App, plugin: CanvasAutoLayoutPlugin) {
    super(app, plugin);
    this.plugin = plugin;
  }

  display(): void {
    const { containerEl } = this;
    containerEl.empty();

    for (const spec of NUMERIC_SETTINGS) {
      new Setting(containerEl)
        .setName(spec.name)
        .setDesc(spec.description)
        .addText((text) =>
          text
            .setPlaceholder(String(DEFAULT_LAYOUT_OPTIONS[spec.key]))
            .setValue(String(this.plugin.settings[spec.key]))
            .onChange(async (value) => {
              const parsed = Number(value);
              if (value.trim() === "" || !Number.isFinite(parsed)) {
                new Notice(`Invalid setting: ${spec.name} must be a number`);
                return;
              }
              await this.updateSetting(spec.key, parsed);
            }),
        );
    }

    new Setting(containerEl)
      .setName("Preserve band order")
      .setDesc("Keep the existing top-to-bottom order of top-level groups instead of optimising it from edge flow.")
      .addToggle((toggle) =>
        toggle
          .setValue(this.plugin.settings.preserveBandOrder)
          .onChange(async (value) => {
            await this.updateSetting("preserveBandOrder", value);
          }),
      );
  }

  private async updateSetting<K extends keyof CanvasAutoLayoutSettings>(
    key: K,
    value: CanvasAutoLayoutSettings[K],
  ): Promise<void> {
    const candidate = { ...this.plugin.settings, [key]: value };
    const errors = validateOptions(candidate);
    if (errors.length > 0) {
      new Notice(`Invalid setting: ${errors.join("; ")}`);
      return;
    }
    this.plugin.settings = candidate;
    await this.plugin.saveSettings();
  }
}
