import { webview } from '@kit.ArkWeb';
import { http } from '@kit.NetworkKit';
import { picker, fileIo, fileUri } from '@kit.CoreFileKit';
import { util } from '@kit.ArkTS';
import { common } from '@kit.AbilityKit';
import { window } from '@kit.ArkUI';
import { BusinessError } from '@kit.BasicServicesKit';
import { hilog } from '@kit.PerformanceAnalysisKit';

const DOMAIN: number = 0x0000;
const TAG: string = 'ApiKeyMgr';
const APP_ORIGIN: string = 'https://apikeymgr.local';
const APP_START_URL: string = 'https://apikeymgr.local/index.html';
const NATIVE_OBJECT_NAME: string = 'Native';
const HTTP_TIMEOUT_MS: number = 8000;
const HTTP_MAX_BYTES: number = 1048576;
const HTTP_USER_AGENT: string = 'apikeymgr/1.4';

interface NativeHttpRequest {
  id?: number;
  url?: string;
  method?: string;
  headers?: Record<string, string>;
  body?: string;
}

interface NativeHttpResult {
  ok: boolean;
  status: number;
  msg: string;
  resp: string;
}

interface BridgeExportResult {
  ok: boolean;
  path?: string;
  msg?: string;
  canceled?: boolean;
}

// 桥接对象不能依赖 this（ArkWeb 只注册方法，不暴露属性），这里用模块级变量保存上下文和 Web 控制器。
let bridgeContext: common.UIAbilityContext | null = null;
let bridgeController: webview.WebviewController | null = null;

function initNativeBridge(ctx: common.UIAbilityContext, controller: webview.WebviewController): void {
  bridgeContext = ctx;
  bridgeController = controller;
}

function callJs(script: string): void {
  const controller: webview.WebviewController | null = bridgeController;
  if (controller === null) {
    return;
  }
  try {
    controller.runJavaScript(script).catch((err: BusinessError) => {
      hilog.warn(DOMAIN, TAG, 'runJavaScript failed: %{public}s', JSON.stringify(err));
    });
  } catch (err) {
    hilog.warn(DOMAIN, TAG, 'runJavaScript exception: %{public}s', JSON.stringify(err));
  }
}

function deliverHttp(id: number, result: NativeHttpResult): void {
  const resultJson: string = JSON.stringify(result);
  callJs('window.__nativeHttp && window.__nativeHttp(' +
    JSON.stringify(id) + ',' + JSON.stringify(resultJson) + ')');
}

function notifyImportError(msg: string): void {
  callJs('window.__nativeImportErr && window.__nativeImportErr(' + JSON.stringify(msg) + ')');
}

function statusMessage(status: number): string {
  if (status >= 200 && status < 300) {
    return 'HTTP ' + status + ' · 连接正常';
  }
  if (status === 401 || status === 403) {
    return 'HTTP ' + status + ' · 鉴权失败，请检查密钥';
  }
  if (status === 429) {
    return 'HTTP 429 · 密钥有效（触发限流或额度不足）';
  }
  if (status === 404) {
    return 'HTTP 404 · 接口不存在';
  }
  return 'HTTP ' + status + ' · 请求未通过';
}

function networkErrorMessage(e: BusinessError): string {
  const code: number = e !== null && e !== undefined && typeof e.code === 'number' ? e.code : 0;
  const raw: string = e !== null && e !== undefined && e.message ? e.message : '';
  if (code === 2300006 || /resolve|host name/i.test(raw)) {
    return '域名无法解析，请检查网络或地址';
  }
  if (code === 2300028 || /timeout/i.test(raw)) {
    return '请求超时（8s）';
  }
  if (code === 2300058 || code === 2300059 || code === 2300060 || code === 2300077 ||
    /SSL|TLS|certificate/i.test(raw)) {
    return 'TLS/证书校验失败：' + raw;
  }
  if (code === 2300997) {
    return '明文 HTTP 被系统拦截：' + raw;
  }
  if (code === 2300003) {
    return '网址格式不正确';
  }
  if (code === 2300001) {
    return '不支持的协议（仅支持 http/https）';
  }
  if (code === 2300007) {
    return '无法连接到服务器：' + raw;
  }
  if (code === 2300047) {
    return '重定向次数过多';
  }
  if (code === 2300063) {
    return '响应超过 1MB 大小限制';
  }
  return raw.length > 0 ? '请求失败：' + raw : '无法连接到服务器';
}

async function runHttp(payload: NativeHttpRequest): Promise<void> {
  const id: number = typeof payload.id === 'number' ? payload.id : 0;
  const url: string = typeof payload.url === 'string' ? payload.url.trim() : '';
  if (url.length === 0 || !/^https?:\/\//i.test(url)) {
    const bad: NativeHttpResult = {
      ok: false,
      status: 0,
      msg: '不支持的地址协议（仅支持 http/https）',
      resp: ''
    };
    deliverHttp(id, bad);
    return;
  }

  const payloadHeaders: Record<string, string> =
    payload.headers !== undefined && payload.headers !== null ? payload.headers : {};
  const headers: Record<string, string> = {};
  const headerKeys: string[] = Object.keys(payloadHeaders);
  for (let i = 0; i < headerKeys.length; i++) {
    const key: string = headerKeys[i];
    headers[key] = payloadHeaders[key];
  }
  let hasUserAgent: boolean = false;
  const copiedKeys: string[] = Object.keys(headers);
  for (let i = 0; i < copiedKeys.length; i++) {
    if (copiedKeys[i].toLowerCase() === 'user-agent') {
      hasUserAgent = true;
      break;
    }
  }
  if (!hasUserAgent) {
    headers['User-Agent'] = HTTP_USER_AGENT;
  }

  const methodStr: string = typeof payload.method === 'string' ? payload.method.toUpperCase() : 'GET';
  let method: http.RequestMethod = http.RequestMethod.GET;
  if (methodStr === 'POST') {
    method = http.RequestMethod.POST;
  } else if (methodStr === 'PUT') {
    method = http.RequestMethod.PUT;
  } else if (methodStr === 'DELETE') {
    method = http.RequestMethod.DELETE;
  } else if (methodStr === 'HEAD') {
    method = http.RequestMethod.HEAD;
  } else if (methodStr === 'OPTIONS') {
    method = http.RequestMethod.OPTIONS;
  }

  const body: string = typeof payload.body === 'string' ? payload.body : '';
  const options: http.HttpRequestOptions = {
    method: method,
    header: headers,
    expectDataType: http.HttpDataType.STRING,
    usingCache: false,
    connectTimeout: HTTP_TIMEOUT_MS,
    readTimeout: HTTP_TIMEOUT_MS,
    maxLimit: HTTP_MAX_BYTES
  };
  if (body.length > 0) {
    options.extraData = body;
  }

  let httpRequest: http.HttpRequest | null = null;
  try {
    httpRequest = http.createHttp();
    const response: http.HttpResponse = await httpRequest.request(url, options);
    const status: number = Number(response.responseCode);
    let respText: string = '';
    if (typeof response.result === 'string') {
      respText = response.result;
    } else if (response.result instanceof ArrayBuffer) {
      const decoderOptions: util.TextDecoderOptions = { ignoreBOM: true };
      const decoder: util.TextDecoder = util.TextDecoder.create('utf-8', decoderOptions);
      respText = decoder.decodeToString(new Uint8Array(response.result));
    } else if (response.result !== undefined && response.result !== null) {
      respText = JSON.stringify(response.result);
    }
    if (respText.length > HTTP_MAX_BYTES) {
      respText = respText.substring(0, HTTP_MAX_BYTES);
    }
    const result: NativeHttpResult = {
      ok: status >= 200 && status < 300,
      status: status,
      msg: statusMessage(status),
      resp: respText
    };
    deliverHttp(id, result);
  } catch (err) {
    const e: BusinessError = err as BusinessError;
    const result: NativeHttpResult = {
      ok: false,
      status: 0,
      msg: networkErrorMessage(e),
      resp: ''
    };
    deliverHttp(id, result);
  } finally {
    if (httpRequest !== null) {
      try {
        httpRequest.destroy();
      } catch (err) {
        hilog.warn(DOMAIN, TAG, 'httpRequest.destroy failed: %{public}s', JSON.stringify(err));
      }
    }
  }
}

function saveJsonFile(fileName: string, content: string): Promise<string> {
  return new Promise<string>((resolve: (value: string) => void) => {
    const ctx: common.UIAbilityContext | null = bridgeContext;
    if (ctx === null) {
      const res: BridgeExportResult = { ok: false, msg: '应用上下文尚未初始化' };
      resolve(JSON.stringify(res));
      return;
    }
    try {
      const options: picker.DocumentSaveOptions = new picker.DocumentSaveOptions();
      options.newFileNames = [fileName];
      options.fileSuffixChoices = ['JSON 备份|.json'];
      const documentPicker: picker.DocumentViewPicker = new picker.DocumentViewPicker(ctx);
      documentPicker.save(options).then((uris: Array<string>) => {
        if (!uris || uris.length === 0) {
          const canceledRes: BridgeExportResult = { ok: false, canceled: true, msg: '已取消保存' };
          resolve(JSON.stringify(canceledRes));
          return;
        }
        const uri: string = uris[0];
        let file: fileIo.File | null = null;
        try {
          file = fileIo.openSync(uri, fileIo.OpenMode.READ_WRITE);
          fileIo.writeSync(file.fd, content);
          fileIo.closeSync(file);
          file = null;
          let displayPath: string = uri;
          try {
            displayPath = new fileUri.FileUri(uri).path;
          } catch (err) {
            displayPath = uri;
          }
          const okRes: BridgeExportResult = { ok: true, path: displayPath };
          resolve(JSON.stringify(okRes));
        } catch (err) {
          if (file !== null) {
            try {
              fileIo.closeSync(file);
            } catch (closeErr) {
              hilog.warn(DOMAIN, TAG, 'close export file failed: %{public}s', JSON.stringify(closeErr));
            }
          }
          const e: BusinessError = err as BusinessError;
          const failRes: BridgeExportResult = { ok: false, msg: e.message ? e.message : '写入文件失败' };
          resolve(JSON.stringify(failRes));
        }
      }).catch((err: BusinessError) => {
        const msg: string = err !== null && err !== undefined && err.message ? err.message : '保存失败或已取消';
        const failRes: BridgeExportResult = { ok: false, canceled: true, msg: msg };
        resolve(JSON.stringify(failRes));
      });
    } catch (err) {
      const e: BusinessError = err as BusinessError;
      const failRes: BridgeExportResult = { ok: false, msg: e.message ? e.message : '无法打开保存对话框' };
      resolve(JSON.stringify(failRes));
    }
  });
}

function selectJsonFile(): void {
  const ctx: common.UIAbilityContext | null = bridgeContext;
  if (ctx === null) {
    notifyImportError('应用上下文尚未初始化');
    return;
  }
  try {
    const options: picker.DocumentSelectOptions = new picker.DocumentSelectOptions();
    options.maxSelectNumber = 1;
    options.fileSuffixFilters = ['JSON 备份|.json'];
    const documentPicker: picker.DocumentViewPicker = new picker.DocumentViewPicker(ctx);
    documentPicker.select(options).then((uris: Array<string>) => {
      if (!uris || uris.length === 0) {
        return;
      }
      const uri: string = uris[0];
      let file: fileIo.File | null = null;
      try {
        file = fileIo.openSync(uri, fileIo.OpenMode.READ_ONLY);
        const stat: fileIo.Stat = fileIo.statSync(file.fd);
        const size: number = stat.size;
        if (size <= 0) {
          fileIo.closeSync(file);
          file = null;
          notifyImportError('文件为空');
          return;
        }
        if (size > 10 * 1024 * 1024) {
          fileIo.closeSync(file);
          file = null;
          notifyImportError('文件过大（超过 10 MB）');
          return;
        }
        const buffer: ArrayBuffer = new ArrayBuffer(size);
        const readLen: number = fileIo.readSync(file.fd, buffer);
        fileIo.closeSync(file);
        file = null;
        const decoderOptions: util.TextDecoderOptions = { ignoreBOM: true };
        const decoder: util.TextDecoder = util.TextDecoder.create('utf-8', decoderOptions);
        const text: string = decoder.decodeToString(new Uint8Array(buffer, 0, readLen));
        callJs('window.__nativeImportJson && window.__nativeImportJson(' + JSON.stringify(text) + ')');
      } catch (err) {
        if (file !== null) {
          try {
            fileIo.closeSync(file);
          } catch (closeErr) {
            hilog.warn(DOMAIN, TAG, 'close import file failed: %{public}s', JSON.stringify(closeErr));
          }
        }
        const e: BusinessError = err as BusinessError;
        notifyImportError(e.message ? e.message : '无法读取文件');
      }
    }).catch((err: BusinessError) => {
      const msg: string = err !== null && err !== undefined && err.message ? err.message : '';
      if (msg.length > 0 && !/cancel/i.test(msg)) {
        notifyImportError(msg);
      }
    });
  } catch (err) {
    const e: BusinessError = err as BusinessError;
    notifyImportError(e.message ? e.message : '无法打开文件选择器');
  }
}

/**
 * 注入到 WebView 的 window.Native 对象。
 * 只声明方法、不使用 this（ArkWeb 不向页面暴露对象属性），匹配 app.js 原有桥接契约。
 */
class NativeBridge {
  http(arg: string): void {
    let payload: NativeHttpRequest | null = null;
    try {
      payload = JSON.parse(arg) as NativeHttpRequest;
    } catch (err) {
      hilog.warn(DOMAIN, TAG, 'Native.http invalid JSON: %{public}s', JSON.stringify(err));
    }
    if (payload !== null) {
      runHttp(payload);
    }
  }

  exportJson(fileName: string, txt: string): Promise<string> {
    return saveJsonFile(fileName, txt);
  }

  pickJson(): void {
    selectJsonFile();
  }
}

@Entry
@Component
struct Index {
  controller: webview.WebviewController = new webview.WebviewController();
  bridge: NativeBridge = new NativeBridge();
  appContext: common.UIAbilityContext | null = null;
  mainWindow: window.Window | null = null;

  aboutToAppear(): void {
    this.appContext = getContext(this) as common.UIAbilityContext;
    initNativeBridge(this.appContext, this.controller);
    this.initMainWindow();
  }

  initMainWindow(): void {
    const ctx: common.UIAbilityContext | null = this.appContext;
    if (ctx === null) {
      return;
    }
    try {
      window.getLastWindow(ctx).then((win: window.Window) => {
        this.mainWindow = win;
        this.updateSafeArea();
      }).catch((err: BusinessError) => {
        hilog.warn(DOMAIN, TAG, 'getLastWindow failed: %{public}s', JSON.stringify(err));
      });
    } catch (err) {
      hilog.warn(DOMAIN, TAG, 'getLastWindow exception: %{public}s', JSON.stringify(err));
    }
  }

  /**
   * 把状态栏（挖孔区）和底部手势指示条的高度（vp，等于网页 CSS px）注入页面：
   * 页面用 CSS 变量 --safe-top / --safe-bottom 给顶栏和底部悬浮 Tab 留出避让空间，
   * 但背景渐变仍然铺满整个屏幕（含状态栏与手势条区域），实现无白边的沉浸式全屏。
   */
  updateSafeArea(): void {
    const win: window.Window | null = this.mainWindow;
    if (win === null) {
      return;
    }
    try {
      const statusArea: window.AvoidArea = win.getWindowAvoidArea(window.AvoidAreaType.TYPE_SYSTEM);
      const indicatorArea: window.AvoidArea =
        win.getWindowAvoidArea(window.AvoidAreaType.TYPE_NAVIGATION_INDICATOR);
      const ui = this.getUIContext();
      const topVp: number = Math.round(ui.px2vp(statusArea.topRect.height));
      let bottomVp: number = Math.round(ui.px2vp(indicatorArea.bottomRect.height));
      if (bottomVp <= 0) {
        bottomVp = Math.round(ui.px2vp(statusArea.bottomRect.height));
      }
      callJs('window.__setSafeArea && window.__setSafeArea(' + topVp + ',' + bottomVp + ')');
      hilog.info(DOMAIN, TAG, 'safe area pushed: top=%{public}d vp bottom=%{public}d vp', topVp, bottomVp);
    } catch (err) {
      hilog.warn(DOMAIN, TAG, 'updateSafeArea failed: %{public}s', JSON.stringify(err));
    }
  }

  aboutToDisappear(): void {
    try {
      this.controller.deleteJavaScriptRegister(NATIVE_OBJECT_NAME);
    } catch (err) {
      hilog.warn(DOMAIN, TAG, 'deleteJavaScriptRegister failed: %{public}s', JSON.stringify(err));
    }
  }

  onBackPress(): boolean {
    try {
      if (this.controller.accessBackward()) {
        this.controller.backward();
        return true;
      }
    } catch (err) {
      hilog.warn(DOMAIN, TAG, 'backward failed: %{public}s', JSON.stringify(err));
    }
    return false;
  }

  buildLocalResponse(url: string): WebResourceResponse | null {
    if (url !== APP_ORIGIN && !url.startsWith(APP_ORIGIN + '/')) {
      return null;
    }
    let pathPart: string = url.substring(APP_ORIGIN.length);
    const queryIndex: number = pathPart.indexOf('?');
    if (queryIndex >= 0) {
      pathPart = pathPart.substring(0, queryIndex);
    }
    const hashIndex: number = pathPart.indexOf('#');
    if (hashIndex >= 0) {
      pathPart = pathPart.substring(0, hashIndex);
    }
    if (pathPart.length === 0 || pathPart === '/') {
      pathPart = '/index.html';
    }
    try {
      pathPart = decodeURIComponent(pathPart);
    } catch (err) {
      hilog.warn(DOMAIN, TAG, 'decodeURIComponent failed: %{public}s', JSON.stringify(err));
    }
    if (pathPart.indexOf('..') >= 0 || pathPart.indexOf('\\') >= 0) {
      return this.notFoundResponse();
    }
    if (!pathPart.startsWith('/')) {
      pathPart = '/' + pathPart;
    }
    const rawPath: string = 'www' + pathPart;
    const ctx: common.UIAbilityContext | null = this.appContext;
    if (ctx === null) {
      return null;
    }
    try {
      const content: Uint8Array = ctx.resourceManager.getRawFileContentSync(rawPath);
      const copy: Uint8Array = content.slice();
      const mime: string = this.mimeTypeFor(pathPart);
      const isText: boolean = mime.indexOf('text/') === 0 || mime === 'application/javascript' ||
        mime === 'application/json' || mime === 'application/manifest+json' || mime === 'image/svg+xml';
      const response: WebResourceResponse = new WebResourceResponse();
      response.setResponseData(copy.buffer as ArrayBuffer);
      response.setResponseEncoding('utf-8');
      response.setResponseMimeType(mime);
      response.setResponseCode(200);
      response.setReasonMessage('OK');
      const headers: Header[] = [
        { headerKey: 'Content-Type', headerValue: isText ? mime + '; charset=utf-8' : mime },
        { headerKey: 'Cache-Control', headerValue: 'no-store, no-cache, must-revalidate' },
        { headerKey: 'Pragma', headerValue: 'no-cache' }
      ];
      response.setResponseHeader(headers);
      response.setResponseIsReady(true);
      return response;
    } catch (err) {
      hilog.warn(DOMAIN, TAG, 'rawfile not found: %{public}s', rawPath);
      return this.notFoundResponse();
    }
  }

  notFoundResponse(): WebResourceResponse {
    const response: WebResourceResponse = new WebResourceResponse();
    response.setResponseData('404 Not Found');
    response.setResponseEncoding('utf-8');
    response.setResponseMimeType('text/plain');
    response.setResponseCode(404);
    response.setReasonMessage('Not Found');
    const headers: Header[] = [
      { headerKey: 'Cache-Control', headerValue: 'no-store' }
    ];
    response.setResponseHeader(headers);
    response.setResponseIsReady(true);
    return response;
  }

  mimeTypeFor(path: string): string {
    const lower: string = path.toLowerCase();
    if (lower.endsWith('.html') || lower.endsWith('.htm')) {
      return 'text/html';
    }
    if (lower.endsWith('.css')) {
      return 'text/css';
    }
    if (lower.endsWith('.js') || lower.endsWith('.mjs')) {
      return 'application/javascript';
    }
    if (lower.endsWith('.json')) {
      return 'application/json';
    }
    if (lower.endsWith('.webmanifest')) {
      return 'application/manifest+json';
    }
    if (lower.endsWith('.svg')) {
      return 'image/svg+xml';
    }
    if (lower.endsWith('.png')) {
      return 'image/png';
    }
    if (lower.endsWith('.jpg') || lower.endsWith('.jpeg')) {
      return 'image/jpeg';
    }
    if (lower.endsWith('.webp')) {
      return 'image/webp';
    }
    if (lower.endsWith('.ico')) {
      return 'image/x-icon';
    }
    if (lower.endsWith('.woff2')) {
      return 'font/woff2';
    }
    return 'application/octet-stream';
  }

  build() {
    Column() {
      Web({ src: APP_START_URL, controller: this.controller })
        .width('100%')
        .height('100%')
        .javaScriptAccess(true)
        .domStorageAccess(true)
        .databaseAccess(true)
        .fileAccess(true)
        .mixedMode(MixedMode.All)
        .cacheMode(CacheMode.None)
        .javaScriptProxy({
          object: this.bridge,
          name: NATIVE_OBJECT_NAME,
          methodList: ['http', 'exportJson', 'pickJson'],
          controller: this.controller
        })
        .onInterceptRequest((event) => {
          if (!event || !event.request) {
            return null;
          }
          const requestUrl: string = event.request.getRequestUrl();
          return this.buildLocalResponse(requestUrl);
        })
        .onPageEnd(() => {
          this.updateSafeArea();
          setTimeout(() => {
            this.updateSafeArea();
          }, 120);
          setTimeout(() => {
            this.updateSafeArea();
          }, 450);
        })
        .onAreaChange(() => {
          this.updateSafeArea();
          setTimeout(() => {
            this.updateSafeArea();
          }, 120);
        })
        .expandSafeArea([SafeAreaType.SYSTEM], [SafeAreaEdge.TOP, SafeAreaEdge.BOTTOM])
    }
    .width('100%')
    .height('100%')
    .backgroundColor('#EEF4FF')
    .expandSafeArea([SafeAreaType.SYSTEM], [SafeAreaEdge.TOP, SafeAreaEdge.BOTTOM])
  }
}
