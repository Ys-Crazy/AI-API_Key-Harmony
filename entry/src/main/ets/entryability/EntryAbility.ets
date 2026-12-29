import { AbilityConstant, UIAbility, Want } from '@kit.AbilityKit';
import { window } from '@kit.ArkUI';
import { hilog } from '@kit.PerformanceAnalysisKit';
import { BusinessError } from '@kit.BasicServicesKit';

const DOMAIN: number = 0x0000;
const TAG: string = 'ApiKeyMgr';

export default class EntryAbility extends UIAbility {
  onCreate(want: Want, launchParam: AbilityConstant.LaunchParam): void {
    hilog.info(DOMAIN, TAG, 'EntryAbility onCreate');
  }

  onDestroy(): void {
    hilog.info(DOMAIN, TAG, 'EntryAbility onDestroy');
  }

  /**
   * 沉浸式全屏（edge-to-edge）：
   *  - setWindowLayoutFullScreen(true)：页面布局铺满整个屏幕，状态栏（含挖孔区）和底部手势指示条都叠在页面之上；
   *  - 系统栏背景透明 + 深色内容图标：页面自己的浅色渐变背景直接透到状态栏和手势条下面，不再出现白色固定条。
   */
  private enableEdgeToEdge(win: window.Window): void {
    try {
      win.setWindowLayoutFullScreen(true).then(() => {
        hilog.info(DOMAIN, TAG, 'setWindowLayoutFullScreen(true) succeeded');
      }).catch((err: BusinessError) => {
        hilog.warn(DOMAIN, TAG, 'setWindowLayoutFullScreen failed: code=%{public}d message=%{public}s',
          err.code, err.message);
      });
    } catch (err) {
      const e: BusinessError = err as BusinessError;
      hilog.warn(DOMAIN, TAG, 'setWindowLayoutFullScreen exception: %{public}s', JSON.stringify(e));
    }

    const barProps: window.SystemBarProperties = {
      statusBarColor: '#00000000',
      statusBarContentColor: '#1C1F2E',
      navigationBarColor: '#00000000',
      navigationBarContentColor: '#1C1F2E'
    };
    try {
      win.setWindowSystemBarProperties(barProps).then(() => {
        hilog.info(DOMAIN, TAG, 'setWindowSystemBarProperties succeeded');
      }).catch((err: BusinessError) => {
        hilog.warn(DOMAIN, TAG, 'setWindowSystemBarProperties failed: code=%{public}d message=%{public}s',
          err.code, err.message);
      });
    } catch (err) {
      const e: BusinessError = err as BusinessError;
      hilog.warn(DOMAIN, TAG, 'setWindowSystemBarProperties exception: %{public}s', JSON.stringify(e));
    }
  }

  onWindowStageCreate(windowStage: window.WindowStage): void {
    hilog.info(DOMAIN, TAG, 'EntryAbility onWindowStageCreate');
    try {
      const mainWindow: window.Window = windowStage.getMainWindowSync();
      this.enableEdgeToEdge(mainWindow);
    } catch (err) {
      const e: BusinessError = err as BusinessError;
      hilog.warn(DOMAIN, TAG, 'getMainWindowSync failed: %{public}s', JSON.stringify(e));
    }
    windowStage.loadContent('pages/Index', (err: BusinessError) => {
      if (err && err.code) {
        hilog.error(DOMAIN, TAG, 'Failed to load content. code=%{public}d message=%{public}s',
          err.code, err.message);
        return;
      }
      hilog.info(DOMAIN, TAG, 'Succeeded in loading pages/Index');
    });
  }

  onWindowStageDestroy(): void {
    hilog.info(DOMAIN, TAG, 'EntryAbility onWindowStageDestroy');
  }

  onForeground(): void {
    hilog.info(DOMAIN, TAG, 'EntryAbility onForeground');
  }

  onBackground(): void {
    hilog.info(DOMAIN, TAG, 'EntryAbility onBackground');
  }
}
