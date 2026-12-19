import { Capacitor, registerPlugin, type PluginListenerHandle } from '@capacitor/core';
import type { View, WidgetConfig } from '@mosaic-home/ha-widgets';

/** The colours a home-screen widget is drawn with: "#rrggbb" for each role. */
export interface WidgetPalette {
  surface: string;
  raised: string;
  text: string;
  muted: string;
  faint: string;
  accent: string;
  onAccent: string;
  success: string;
  warning: string;
  danger: string;
  info: string;
  heat: string;
  cool: string;
  lightOn: string;
}

/** How a widget looks: fixed light or dark, or following the phone ("system"). */
export interface WidgetTheme {
  mode: 'system' | 'light' | 'dark';
  light: WidgetPalette;
  dark: WidgetPalette;
  /** `system`: the launcher's own widget radius (Android 12+; Material's 16 dp before). */
  corners: 'system' | 'sharp' | 'small' | 'medium' | 'round';
  /** 0..1: how solid the background is. */
  opacity: number;
  /** The theme it was made from, for the app's own pickers. */
  themeId?: string;
  /**
   * Android 12+: colours from the phone's own palette (the wallpaper's), keeping `light`/`dark`'s status
   * colours; older phones draw `light` and `dark`.
   */
  dynamic?: boolean;
}

/** The account widgets use when the app isn't running. Its tokens stay in the plugin's secure storage. */
export interface WidgetAccount {
  accountId: string;
  /** Addresses to try, in order. */
  urls: string[];
  /** The app's OAuth client id, for refreshing the token. */
  clientId: string;
  /** Home Assistant's temperature unit ("°C"). */
  temperatureUnit: string;
  /** Home Assistant's length unit ("km" or "mi"), for distances. Without it, miles go with "°F". */
  lengthUnit?: string;
}

export interface PlacedWidget {
  widgetId: number;
  /** The launcher's widget type; the config's type once set up. */
  type: string | null;
  config: WidgetConfig | null;
  theme: WidgetTheme | null;
  /** What it showed last, and when (epoch ms; 0 if never). */
  view: View | null;
  updatedAt: number;
  /** Its current size in dp. */
  width: number;
  height: number;
}

/** How the launcher draws widgets, in dp. */
export interface LauncherInfo {
  /** The widget's corner radius ("system" corners). */
  cornerRadius: number;
  /** The radius for containers inside a widget. */
  innerRadius: number;
  /** Android 12+: the phone's palette as widget colours (without the status, heating and cooling colours, which stay the theme’s). */
  palette?: { light: Partial<WidgetPalette>; dark: Partial<WidgetPalette> };
}

interface HomeWidgetsPlugin {
  isSupported(): Promise<{ engine: boolean; pinning: boolean }>;
  launcher(): Promise<LauncherInfo>;
  setAccount(options: { account: WidgetAccount | null }): Promise<void>;
  list(): Promise<{ widgets: PlacedWidget[] }>;
  save(options: { widgetId: number; config: WidgetConfig; theme: WidgetTheme }): Promise<void>;
  pin(options: { config: WidgetConfig; theme: WidgetTheme }): Promise<{ requested: boolean }>;
  refresh(options: { widgetId?: number }): Promise<void>;
  setInterval(options: { minutes: number }): Promise<void>;
  getInterval(): Promise<{ minutes: number }>;
  takeConfigureRequest(): Promise<{ widgetId: number | null; type: string | null; config?: WidgetConfig | null; theme?: WidgetTheme | null }>;
  finishConfigure(options: { widgetId: number; config?: WidgetConfig; theme?: WidgetTheme }): Promise<void>;
  takeOpenRequest(): Promise<{ widgetId: number | null }>;
  addListener(event: 'changed', listener: () => void): Promise<PluginListenerHandle>;
  addListener(event: 'open', listener: (event: { widgetId: number }) => void): Promise<PluginListenerHandle>;
}

const plugin = registerPlugin<HomeWidgetsPlugin>('HomeWidgets');
const native = Capacitor.getPlatform() === 'android';

/**
 * Home-screen widgets. Off Android (the browser preview) every call is a harmless no-op, so an app can
 * call these unconditionally.
 */
export const homeWidgets = {
  available: native,
  /** The launcher's widget corners; Material's defaults off Android. */
  async launcher(): Promise<LauncherInfo> {
    return native ? plugin.launcher() : { cornerRadius: 16, innerRadius: 8 };
  },
  async isSupported(): Promise<{ engine: boolean; pinning: boolean }> {
    return native ? plugin.isSupported() : { engine: false, pinning: false };
  },
  async setAccount(account: WidgetAccount | null): Promise<void> {
    if (native) await plugin.setAccount({ account });
  },
  async list(): Promise<PlacedWidget[]> {
    return native ? (await plugin.list()).widgets : [];
  },
  async save(widgetId: number, config: WidgetConfig, theme: WidgetTheme): Promise<void> {
    if (native) await plugin.save({ widgetId, config, theme });
  },
  /** Asks the launcher to place a new widget; false when it can't (the person adds it from the launcher). */
  async pin(config: WidgetConfig, theme: WidgetTheme): Promise<boolean> {
    return native ? (await plugin.pin({ config, theme })).requested : false;
  },
  async refresh(widgetId?: number): Promise<void> {
    if (native) await plugin.refresh(widgetId === undefined ? {} : { widgetId });
  },
  async setInterval(minutes: number): Promise<void> {
    if (native) await plugin.setInterval({ minutes });
  },
  async getInterval(): Promise<number> {
    return native ? (await plugin.getInterval()).minutes : 30;
  },
  /** Set when the launcher opened the app to set up a widget it is placing. */
  async takeConfigureRequest(): Promise<{ widgetId: number; type: string | null; config: WidgetConfig | null; theme: WidgetTheme | null } | null> {
    if (!native) return null;
    const request = await plugin.takeConfigureRequest();
    // Native JSON drops null values: a missing id means no request.
    return typeof request.widgetId !== 'number'
      ? null
      : { widgetId: request.widgetId, type: request.type ?? null, config: request.config ?? null, theme: request.theme ?? null };
  },
  /** Places the widget being set up with these settings, or (without them) cancels it. */
  async finishConfigure(widgetId: number, settings?: { config: WidgetConfig; theme: WidgetTheme }): Promise<void> {
    if (native) await plugin.finishConfigure(settings ? { widgetId, ...settings } : { widgetId });
  },
  /** The widget whose tap opened the app, once. */
  async takeOpenRequest(): Promise<number | null> {
    if (!native) return null;
    const { widgetId } = await plugin.takeOpenRequest();
    return typeof widgetId === 'number' ? widgetId : null;
  },
  async onChanged(listener: () => void): Promise<() => void> {
    if (!native) return () => undefined;
    const handle = await plugin.addListener('changed', listener);
    return () => void handle.remove();
  },
  async onOpen(listener: (widgetId: number) => void): Promise<() => void> {
    if (!native) return () => undefined;
    const handle = await plugin.addListener('open', (event) => listener(event.widgetId));
    return () => void handle.remove();
  },
};
