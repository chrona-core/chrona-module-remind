# remind 源码与检查

本仓库维护应用源码及应用私有测试。Chrona 主仓只提供通用 kernel、宿主、CLI、SDK 与合同；不再保存应用源码、应用共享业务包或固定应用副本。应用间组合测试放在拥有者的 `integration/`，使用同级 `chrona-module-*` checkout；通用 kernel/宿主测试依赖使用同级 `Chrona/` checkout。这些路径用于开发组合，不是自动安装或运行应用的入口。

保留退役应用源码及测试不表示恢复运行、安装或发布；恢复需要具体授权。

按声明准备依赖后断网构建。在独立运行包中执行 `test.ts`，覆盖投递回执、重复登记和 Web 暂时不可用时的重试。

```sh
chrona package prepare . --cache ../build-cache
chrona package build . ../release/remind --cache ../build-cache --web-sdk ../web/sdk/build-page.js
```
