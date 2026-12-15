# KG Ask · 知识图谱问答

Chrome / Edge 的 Manifest V3 扩展。连接 RDF SPARQL 查询端点，用自然语言提问，查看生成的 SPARQL、回答及相关子图。

## 安装

1. 解压扩展包。
2. 打开 Chrome 的 `chrome://extensions` 或 Edge 的 `edge://extensions`，启用开发者模式。
3. 选择“加载已解压的扩展程序”，选中包含 `manifest.json` 的文件夹。
4. 点击工具栏中的 KG Ask 图标，打开问答窗口。

## 配置与使用

1. 在“连接设置”填入 SPARQL 查询端点的完整 URL，例如 `https://example.org/sparql`。此处需要查询接口地址；普通网页地址无法直接作为端点。
2. 如端点需要 HTTP Basic 认证，填写用户名和密码。
3. 填写兼容 OpenAI Chat Completions 的完整接口地址、模型名和 API Key。默认地址与模型可修改；本地无鉴权服务可不填 Key。
4. 保存连接并在浏览器提示中授权访问对应站点。
5. 输入问题并点击“回答问题”。可编辑并执行 SPARQL，查看表格、子图和三元组。子图查询可在折叠区域编辑并单独执行。

## 工作方式

扩展从端点采样谓词和类型，按问题检索常见标签，再让模型生成只读查询。SELECT 三元组和 CONSTRUCT 结果直接绘图；其他查询使用针对问题生成的 CONSTRUCT 查询。缺少子图查询时，SELECT 结果中的资源可使用有限的一跳邻域。图中悬停关系查看谓词，点击节点查看完整值。

模型收到问题、采样的谓词与类型、匹配的实体及查询结果摘要。请仅配置允许接收这些数据的模型服务。密码和 API Key 存在浏览器会话存储中；其他连接设置保存在本机扩展存储中。重新启动浏览器后可能需要重新输入密码和 Key。

## 接口与限制

- 端点须支持 SPARQL 1.1 HTTP POST、SELECT/ASK 的 SPARQL JSON 和 CONSTRUCT 的 N-Triples 响应。
- 支持 HTTP Basic 认证；建议对含凭据的连接使用 HTTPS。请求不跟随重定向。
- 模型接口须返回 Chat Completions 的 `choices[0].message.content`。
- 查询仅允许 SELECT、ASK、CONSTRUCT；禁止更新、SERVICE 和 FROM。图谱结构采样及模型生成可能不完整，可手动修订查询。
- 请求超时和响应大小有限制。图形最多展示 75 个节点和 100 条关系；完整的已接收三元组可在表格中查看，CONSTRUCT 解析最多保留 1000 条。
- 代码为原生 JavaScript，无构建步骤或外部脚本依赖。
