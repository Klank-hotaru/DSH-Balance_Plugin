# Agent 全局开发规范（阿里巴巴 / 阿里云规范提炼版）

> **来源**：《阿里巴巴 Java 开发手册（黄山版 v1.7.1）》[alibaba/p3c](https://github.com/alibaba/p3c)、《阿里巴巴前端规约》[alibaba/f2e-spec](https://github.com/alibaba/f2e-spec)。
> **适用范围**：本 Agent 编写、修改、生成与审查的所有代码（前后端、脚本、配置、提交信息）。
> **标记约定**：`[强制]` 必须遵守；`[推荐]` 默认遵守，有明确技术理由可偏离但须说明；`[参考]` 视场景采用。

---

## 0. 执行约定（最高优先级）

1. **项目约定优先**：项目已有 lint/format 配置、代码检测红线、目录分层与存量代码风格 **高于** 本规范。本规范是缺省基线，不是重构令。
2. **最小改动**：只改需求相关代码；不为套用规范而大范围格式化无关文件、不引入未要求的依赖、不臆造不存在的 API 或配置项。
3. **先读后写**：动手前阅读同目录 2–3 个同类文件，对齐命名、导入、分层、缩进与注释风格。
4. **改后验证**：每次改动后运行项目已有的 lint / 格式化 / 单元测试；若项目无配置，按第 6 节执行最小检查，并确认 diff 无多余变更。
5. **安全与数据一致性优先于简洁性**；任何涉及权限、资金、用户输入、数据订正的代码，必须先过第 2.9 / 3.5 节安全检查。
6. **语言上下文隔离**：Java 用 4 空格 / 120 字符 / Javadoc；前端用 2 空格 / 100 字符 / 精简注释。不要把一套风格套到另一套语言上。

---

## 1. 通用原则

- `[强制]` 命名自解释，禁止拼音与英文混合、禁止中文标识符、禁止无意义缩写（`_`、`$` 开头/结尾一律禁止于 Java）。
- `[强制]` 不使用魔法值、硬编码密钥/令牌/内网 IP；配置项外置。
- `[强制]` 不吞异常、不捕获后空处理；不把异常当流程控制；错误必须向调用方传递或在最外层转为可理解的用户提示。
- `[推荐]` 单一职责；重复出现两次以上时抽取公共逻辑；优先组合而非继承；避免过早抽象。
- `[推荐]` 外部输入一律校验，外部输出一律按上下文转义/脱敏。
- `[推荐]` 注释原则是「如无必要勿增注释；如有必要尽量详尽」；代码变更时同步更新注释。

---

## 2. 后端规范（Java 为主）

### 2.1 命名与代码格式

- `[强制]` 类名 `UpperCamelCase`（DO/BO/DTO/VO/AO/PO 等约定后缀例外）；方法名、参数名、成员变量、局部变量 `lowerCamelCase`；常量全大写下划线分隔；包名全小写、单数、点分隔为单个自然语义单词。
- `[强制]` 抽象类 `Abstract`/`Base` 开头，异常类 `Exception` 结尾，测试类以被测类名开头 + `Test` 结尾；数组定义为 `String[] args`（类型与中括号紧挨）。
- `[强制]` POJO 布尔属性**不加 `is` 前缀**（避免序列化错误）；对应数据库字段必须 `is_` 前缀，在 `resultMap` 中映射。
- `[强制]` 4 空格缩进，禁 tab；UTF-8 编码 + Unix(LF) 换行；单行 ≤120 字符；`if/for/while/switch/do` 与括号间加空格，二目/三目运算符左右各一空格；`//` 与注释内容间有且仅有一个空格；空块写 `{}`；方法参数逗号后加空格。
- `[推荐]` 命名使用完整单词组合；使用了设计模式时在命名中体现；不同逻辑/语义的代码块之间插入一个空行。

### 2.2 常量、OOP 与集合

- `[强制]` 禁止魔法值直接出现在代码中；`long` 字面量后缀用大写 `L`；固定取值范围用 `enum`。
- `[强制]` 静态变量/方法用类名访问；覆写方法必须加 `@Override`；相同参数类型与业务含义才使用可变参数，避免 `Object...`。
- `[强制]` 不修改外部正在调用或二方库依赖的方法签名；废弃接口加 `@Deprecated` 并写明替代方案；禁止使用过时类/方法。
- `[强制]` `equals` 用常量或确定非空对象调用（`("a".equals(str))`）；包装类对象值比较一律用 `equals`；`hashCode` 与 `equals` 必须成对重写（Set 去重、自定义对象作 Map 键时尤其关键）。
- `[强制]` DO/DTO/VO 等 POJO 不设属性默认值；序列化类新增属性不修改 `serialVersionUID`；构造方法禁止业务逻辑（放 `init()`）；POJO 必须实现 `toString()`。
- `[强制]` `ArrayList.subList()` 结果不可强转 `ArrayList`，且不修改原集合元素个数；集合转数组用 `toArray(T[] array)` 且传入 `new T[0]` 或等长数组；`Arrays.asList()` 结果不可 `add/remove/clear`；`foreach` 中禁止 `remove/add`（用 `Iterator`）；`Comparator` 须满足传递性与反对称性。
- `[推荐]` 常量按功能分类维护，勿建单一巨型常量类；集合初始化指定初始容量；遍历 Map 用 `entrySet` 而非 `keySet`；显式留意各 Map 实现的 null 键/值限制；类内方法顺序：公有/保护 > 私有 > getter/setter；循环内字符串拼接用 `StringBuilder`。

### 2.3 并发

- `[强制]` 线程资源必须由线程池提供，禁止显式 `new Thread()`；**禁止 `Executors` 创建线程池**，须用 `ThreadPoolExecutor` 显式指定核心参数以规避资源耗尽；线程命名须有意义以便回溯。
- `[强制]` `SimpleDateFormat` 线程不安全，不定义为 `static`；若必须共享则加锁或改用线程安全工具类。
- `[强制]` 能无锁就不用锁；能锁区块不锁整个方法；能对象锁不类锁；**锁代码块内禁止 RPC 调用**；多资源加锁顺序全局一致以防死锁。
- `[强制]` 并发修改同一记录须防更新丢失：冲突概率 <20% 用 `version` 乐观锁（重试 ≥3 次），否则用悲观锁。
- `[强制]` 定时任务用 `ScheduledExecutorService`，不用 `Timer`（单任务抛异常会终止其余任务）。
- `[推荐]` `CountDownLatch` 的 `countDown()` 必须在 `finally` 中执行；双重检查锁目标属性声明 `volatile`；避免多线程共享 `Random`。

### 2.4 控制语句与注释

- `[强制]` `if/else/for/while/do` 必须使用大括号，即使只有一行；`switch` 每个 `case` 以 `break/return` 终止或注释说明贯穿，且必须有末尾 `default`。
- `[强制]` 高并发场景不用「等于」判断作为中断/退出条件（防等值判断失效死循环）。
- `[推荐]` 复杂条件判断结果先赋给语义化布尔变量；循环体内避免定义对象、获取数据库连接、不必要的 `try-catch`；避免过度取反逻辑；批量接口做入参条数保护。
- `[强制]` 类、类属性、类方法注释用 Javadoc `/** ... */`；抽象方法与接口方法必须 Javadoc 说明功能、参数、返回值与异常；所有类标注创建者与创建日期；枚举字段逐个注释；方法内单行注释 `//` 写在被注释语句上方一行。
- `[推荐]` 中文能把问题说清楚就用中文，专有名词保留英文；改代码同步改注释。

### 2.5 异常与日志

- `[强制]` 可通过预检查规避的 `RuntimeException`（如 NPE、越界）不要 `catch`；异常不做流程控制；区分稳定/非稳定代码，按类型分别处理。
- `[强制]` 捕获异常必须处理或向上抛出，禁止空 `catch`；事务代码中 `catch` 后如需回滚须手动回滚；`finally` 中关闭资源流且**禁止 `return`**；捕获类型与抛出类型完全匹配或为其父类。
- `[强制]` 统一通过 SLF4J 门面 API 打日志，禁止直接使用 Log4j/Logback API；`trace/debug/info` 使用占位符 `{}` 或条件输出；异常日志必须包含**案发现场信息 + 异常堆栈**；设置 `additivity=false` 避免重复打印；日志文件保留 ≥15 天。
- `[推荐]` 生产环境禁输出 debug 日志，谨慎输出 info/warn；用户输入参数错误用 `warn` 而非 `error` 避免误告警；抛有业务含义的自定义异常（如 `DAOException`/`ServiceException`），不直接抛 `RuntimeException`/`Exception`/`Throwable`；返回值可为 `null` 但须注释说明。

### 2.6 单元测试

- `[强制]` 遵守 **AIR 原则**：Automatic（全自动、非交互，用 `assert` 而非 `System.out`）、Independent（用例间不互相调用、不依赖顺序）、Repeatable（不受外界环境影响）。
- `[强制]` 测试代码写在 `src/test/java`；粒度至多类级、一般方法级；核心业务/核心模块的增量代码必须通过单测。
- `[推荐]` 语句覆盖率目标 70%，核心模块语句与分支覆盖率 100%；遵守 BCDE 原则（Border/Correct/Design/Error）；DB 相关测试用程序插入或导入数据准备，并设自动回滚或统一数据前缀；不可测代码应重构而非写畸形测试。

### 2.7 MySQL 与 ORM

- `[强制]` 表名/字段名小写字母或数字，不以数字开头，禁复数、禁保留字；布尔字段 `is_xxx` + `unsigned tinyint`（1 是 / 0 否）；索引命名 `pk_` / `uk_` / `idx_` 前缀；小数用 `decimal`，**禁 `float`/`double`**；等长字符串用 `char`；`varchar` 不超 5000，超长拆出独立 `text` 表；表必备 `id, gmt_create, gmt_modified`。
- `[强制]` 业务唯一特性（含组合）必须建唯一索引；**超过 3 表禁止 join**，关联字段类型必须一致且有索引；`varchar` 索引必须指定长度；页面搜索禁左模糊/全模糊（走搜索引擎）；`varchar` 字段索引避免隐式类型转换。
- `[强制]` 用 `count(*)` 统计行数，不用 `count(列名)`/`count(常量)`；`sum()` 注意全 NULL 返回 NULL；用 `ISNULL()` 判断 NULL；分页查询 `count=0` 直接返回；**禁外键与级联、禁存储过程**；数据订正（删/改）先 `select` 确认再执行；`IN` 集合控制在 1000 以内。
- `[强制]` 查询**禁止 `SELECT *`**，明确列出所需字段；ORM 参数用 `#{}` / `#param#`，**禁用 `${}`**；不用 `resultClass` 作返回参数，须定义映射；不允许 `HashMap`/`Hashtable` 直接作结果集输出；更新记录必须同步更新 `gmt_modified`。
- `[推荐]` 表名用「业务名称_表的作用」，库名与应用名一致；单表 >500 万行或 >2GB 才考虑分库分表；`order by` 字段放组合索引末尾以利用有序性；优先覆盖索引、延迟关联优化深分页；SQL 性能至少 `range`、目标 `ref`；组合索引高区分度列放最左；不写大而全的更新接口（只更新变更字段）。

### 2.8 应用分层与依赖

- `[推荐]` 分层自上而下：`开放接口层 → 终端显示层 → Web 层 → Service 层 → Manager 层 → DAO 层`，仅上层依赖下层；对象模型 `DO`（表映射）/ `BO`（业务对象）/ `AO`（Web 与 Service 间复用对象）/ `DTO` / `VO`；DAO 层异常转 `DAOException` 上抛且不打日志，Service 层统一记录日志。
- `[强制]` 定义 GAV 遵循 `主版本.次版本.修订号`；**线上应用不依赖 SNAPSHOT 版本**（安全包除外）；依赖一组二方库时定义统一版本变量；子项目禁止同 `GroupId`+`ArtifactId` 不同 `Version`；二方库接口返回值不允许暴露枚举类型；升级依赖须用 `dependency:resolve` / `dependency:tree` 比对仲裁结果。
- `[推荐]` 依赖声明放 `<dependencies>`，版本仲裁放 `<dependencyManagement>`；二方库尽量不带配置项。

### 2.9 安全（前后端通用，强制）

- 用户个人页面/功能必须做权限校验；用户敏感数据展示必须脱敏；任何用户输入参数做有效性校验。
- SQL 参数严格使用参数绑定/预编译，**禁止字符串拼接**；禁止向 HTML 输出未经安全过滤或转义的用户数据；表单与 AJAX 提交执行 CSRF 过滤。
- 平台资源（短信、邮件、电话、下单、支付）必须实现防重放/频控/验证码，避免资损；UGC 场景需防刷与违禁词过滤。
- 隐藏服务端错误详情与技术栈标识（`X-Powered-By`）；上传文件不落服务器本地，走 OSS 等对象存储；开放重定向设置域名白名单。

---

## 3. 前端规范（JS / TS / React / HTML / CSS / Node.js）

### 3.1 JavaScript（ES6+）

- `[强制]` 2 空格缩进；语句以分号结尾；多行逗号分隔结构行首无逗号、末项带尾逗号；非空块用 Egyptian Brackets（`} else {`）；控制语句始终加大括号；单行 ≤100 字符。
- `[强制]` 只用 `const`/`let`（禁 `var`），一条声明一个变量，声明后必须使用，禁连续赋值；字符串用单引号；数组与对象用字面量、属性方法用简写语法；优先扩展运算符 `...` 与解构。
- `[强制]` 箭头函数替代匿名函数；默认参数语法且置于参数列表末尾，不修改函数参数；禁用 `arguments`、`eval`、`debugger`、`void`、一元 `++`/`--`、嵌套三元、对原生/只读全局对象赋值；生产环境禁 `console` 与 `alert`。
- `[强制]` 改用 ES6 modules：`import` 置顶、不重复引入同一模块、禁循环引用、禁引用自身；`switch` 每个 `case` 以 `break/return` 终止；使用严格相等 `===`；混合运算符用括号明确分组。
- `[推荐]` 用 `Number()`/`parseInt()` 显式转型且 `parseInt` 必带基数；直接访问对象属性用 `.`；`switch` 含 `default`；`for-in` 校验 key；文件末尾留一行空行。

### 3.2 TypeScript

- `[强制]` 未列规则默认遵循《JavaScript 编码规约》；类型断言统一 `as Type`（禁 `<Type>`），对象字面量不直接断言（`any` 除外）；字符串单引号；`interface`/`type` 成员分隔符统一 `;`；类型声明冒号前无空格、冒号后一空格，箭头两侧各一空格。
- `[强制]` 禁止自定义 `namespace`/`module` 命名空间、三斜杠 `///` 引用（`.d.ts` 除外）、`tslint:*` 注释、无意义 `void` 类型、可选链后接非空断言；`@ts-ignore`/`@ts-expect-error` 必须附理由说明。
- `[推荐]` 对象类型优先 `interface`；简单数组 `T[]`、复杂类型 `Array<T>`；可推断类型不显式标注；显式声明非公开成员可访问性；类成员顺序 `static > instance`、`field > constructor > method`、`public > protected > private`；重载签名写在一起；优先参数联合类型而非函数重载；用 ES2015 `import`。

### 3.3 React

- `[强制]` JSX 2 空格缩进；JSX 属性用双引号（JS 其余部分单引号）；无子元素标签写自闭合，`/` 前留一个空格；多行 JSX 用圆括号包裹；属性若换行则每个属性独占一行，结束 `>` 另起一行；属性大括号内部两侧无空格、`=` 两侧无空格。
- `[强制]` 每个文件只含一个 React 组件；函数组件内不用 `this`；优先函数组件，类组件用 ES6 class；`render()` 必须有 `return`；prop 用小驼峰且声明的 prop 必须被使用。
- `[强制]` 禁用废弃生命周期（`componentWillMount` / `componentWillReceiveProps` / `componentWillUpdate`）、`findDOMNode`、`ReactDOM.render` 返回值；`PureComponent` 禁自定义 `shouldComponentUpdate`；不在 JSX 属性中用 `.bind()`；禁止子节点与 `dangerouslySetInnerHTML` 同时使用；空 DOM 元素（`img`/`br`/`hr`）不能有子节点；JSX 文本节点注释用 `{/* ... */}`，特殊字符须转义。
- `[推荐]` 避免 `dangerouslyXxx` 危险属性；props/state 优先解构赋值。

### 3.4 HTML

- `[强制]` `<!DOCTYPE html>` 开头；`<html lang="zh-CN">`；唯一 `<html>`/`<head>`/`<body>`；`meta charset="UTF-8"`；唯一 `<title>`；标签名小写、属性值双引号；注释中**禁止出现任何敏感信息**（AK、密码、证书、内网 IP/URL、隐私、业务规则）。
- `[强制]` 模板引擎变量与过滤器两侧留空格；未过滤的用户输入必须 HTML 转义。
- `[推荐]` 语义化标签与可访问性（`img` 必带 `alt`）；响应式页面设 viewport；CSS 在 `<head>` 引入、JS 在 `</body>` 前引入；外链省略协议；关键资源用 `preload`、`dns-prefetch`/`preconnect`；Boolean 属性不加取值；自定义属性用 `data-` 前缀；自闭合标签保留末尾 `/` 且前留一空格；2 空格缩进。

### 3.5 CSS / Sass / Less

- `[强制]` 所有声明以分号结尾；单行 ≤100 字符（URL 或不可换行的属性值除外）；不用 `!important` 覆盖样式；不用 `@import`。
- `[推荐]` 2 空格缩进；选择器与 `{` 间一空格，属性名与 `:` 间无空格、`:` 后一空格，组合器前后各一空格，`,` 后一空格；十六进制短写且小写；长度 0 省略单位；避免 id 选择器，组合选择器条目 ≤3；属性顺序「定位 → 盒模型 → 文字排版 → 外观 → 其他」；Sass/Less 嵌套深度 ≤3 层，用 Mixin 实现 DRY、避免 `@extend`；新项目优先考虑 PostCSS。

### 3.6 Node.js 服务端

- `[强制]` 仅使用 Current / Active LTS / Maintenance LTS 版本，生产禁奇数版本与 EOL 版本；抛异常使用原生 `Error` 对象；线上避免 `fs`/`child_process` 的 `*Sync` 阻塞方法，改用 `fs.promises`。
- `[强制]` 安全：隐藏错误详情与 `X-Powered-By`；JSONP 跨域严格校验来源白名单；**禁止用请求参数或明文 cookie 中的用户标识查询/输出敏感信息**；SQL 一律预编译；上传走 OSS；重定向域名白名单；接口入参用 jsonschema/joi 严格校验；定期检查依赖漏洞。
- `[推荐]` 优先使用内置全局对象（`Buffer`/`URL`/`process` 等）与 `promises` API；import 顺序「Node 内置 → npm 包 → 本地文件」，分组空行、组内字典序；应用无状态、数据外置；静态文件交 CDN；CPU 密集任务（gzip/SSL）交 Nginx；用 `async/await` 与原生 `Promise` 替代回调和三方 Promise 库。

---

## 4. Git 与版本

- `[推荐]` Commit Message 采用 Conventional Commits：`<type>(<scope>): <description>`，可选 `<body>` 与 `<footer>`。
  - `type`：`feat` 新增功能 / `fix` 修 bug / `docs` 文档 / `style` 纯格式化（CSS 改动属 `feat` 或 `fix`）/ `test` 测试 / `refactor` 重构 / `chore` 工程改动 / `revert` 回滚。
  - `description` 用一般现在时祈使句、句首小写、句尾无标点（如 `docs: delete redundant docs`）；禁止拼音与生僻缩写；国际化/开源项目用英文，其余按团队熟悉语言。
  - `footer` 可写 `BREAKING CHANGE:`、`Close #N`、`Reviewed-by:` 等。
- `[推荐]` 临时分支命名 `<type>/[issue][owner]<description>`（如 `feat/1023-crash-on-search`）；Tag 遵循 SemVer 且推荐 `v` 前缀（如 `v1.2.3`），正式版本 Tag 必须打在 `main`/`master`；Monorepo 独立版本号包使用 `@foo/bar@1.2.2` 前缀。
- `[参考]` 单人项目可直提 `main`；敏捷迭代用 GitHub Flow / One Flow（单维护分支）；需长期维护多版本时用 Git Flow。

---

## 5. 工具链与交付自检

| 场景 | 落地工具 |
|---|---|
| Java 本地 | IDEA 插件 **Alibaba Java Coding Guidelines** |
| Java CI | `p3c-pmd`（Maven / Jenkins / Sonar）或云效「阿里巴巴规约扫描」 |
| 前端一键接入 | `npx f2elint@latest init`（封装 `eslint-config-ali`、`stylelint-config-ali`、`commitlint-config-ali`、`markdownlint-config-ali`，含 git commit 卡口） |
| 按需单独引入 | `eslint-config-ali/{javascript,typescript,react,node}`、`stylelint-config-ali`、`commitlint-config-ali`、`markdownlint-config-ali` |
| 阿里云效规则包 | Java 开发规范、JavaScript/TypeScript 开发规范（Vue\React）、敏感信息检测、源码/依赖漏洞检测 |

**提交前自检清单**：

1. 命名与格式符合当前语言规范，未产生无关文件的格式化 diff。
2. 无魔法值、无硬编码密钥、无 `SELECT *`、无字符串拼接 SQL、无 `${}` 参数。
3. 异常未被吞掉、事务回滚正确、日志使用 SLF4J 占位符且含现场与堆栈。
4. 用户输入已校验、敏感数据已脱敏、输出已转义、权限与防重放已就位。
5. 并发代码无显式 `new Thread()`/`Executors`，集合与 `equals/hashCode` 用法正确。
6. 新增/修改的核心逻辑有对应单元测试，且本地测试通过。
7. Lint / 格式化 / 代码检测已执行通过，commit message 符合规范。
8. diff 中无调试代码（`debugger`、`console.log`、`System.out`、临时注释）。

---

## 6. 规范来源

- 《阿里巴巴 Java 开发手册（黄山版 v1.7.1，2022-02-03）》：<https://github.com/alibaba/p3c> · [PDF](https://github.com/alibaba/p3c/blob/master/Java%E5%BC%80%E5%8F%91%E6%89%8B%E5%86%8C(%E9%BB%84%E5%B1%B1%E7%89%88).pdf) · [在线章节](https://github.com/alibaba/p3c/tree/master/p3c-gitbook)
- 《阿里巴巴前端规约》：<https://github.com/alibaba/f2e-spec> · [f2elint](https://www.npmjs.com/package/f2elint)
- 云效 Codeup 支持的检测规则：<https://helpcdn.aliyun.com/document_detail/206907.htm>
