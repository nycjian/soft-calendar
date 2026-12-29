# 素影日历（Soft Calendar）

极简新拟态（Soft UI）风格的 Windows 桌面日历小组件，基于 Electron + React + TypeScript 构建。

## 核心特性
- 新拟态陶瓷质感、无边框透明桌面窗口（Win32 底层剥离原生标题栏，点击桌面失焦无白条）
- 周视图 / 月视图平滑弹性切换，支持中/英文切换与农历显示
- 全界面任意位置拖拽移动、右下角无级缩放、位置固定与右键快捷进设定
- 本地日程增删改查、同日多条轮播预览、到点 Windows 桌面提醒
- 便携绿色版 `.exe`：配置与日程优先保存在 `.exe` 同目录

## 开发与打包
```powershell
npm install
npm run dev      # 开发预览
npm run dist     # 打包单文件便携版 release/素影日历-便携版.exe
```

## 设计者
- 设计者：jian
