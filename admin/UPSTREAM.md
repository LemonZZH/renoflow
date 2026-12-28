# Upstream template

This company workspace is adapted from the official [ant-design/ant-design-pro](https://github.com/ant-design/ant-design-pro) template, tag **v6.0.3**, commit **adfd44085738ca953573a13322c1ba84aca8b9e3** (retrieved 2026-10-25).

Copyright (c) 2019-present Alipay.inc. The MIT license is preserved in [LICENSE.ant-design-pro](LICENSE.ant-design-pro), also included in the frontend image.

The upstream checkout was prepared under the ignored `artifacts/upstream/ant-design-pro`, placed on an isolated branch and trimmed with its `scripts/simple.js`. That script was never run in the RenoFlow business directory. The previous admin source is recoverable from Git commit `0e54da1`; a local baseline archive and 15 screenshots were also saved before migration.

Retained conventions: `config/config.ts`, `config/defaultSettings.ts`, `config/routes.ts`, runtime `src/app.tsx`, server-backed `getInitialState`, `src/access.ts`, Umi Max model/request/layout/access/initialState plugins, PageContainer/ProLayout, ProTable and ProForm/ModalForm/DrawerForm. Business pages are RenoFlow implementations of those conventions, with a unified Ant Design theme.

Removed upstream analytics, remote demo API, mock users and API handlers, settings playground, international locale examples, maps, charts/AI assistant demos, cloud worker, sample pages and unrelated dependencies. No upstream mock API is enabled. Company and customer tokens stay separate; roles are verified with the existing FastAPI `/auth/me` endpoint.

Dependencies follow v6.0.3's React 19 / antd 6 / ProComponents 3 / Umi Max 4 versions and override configuration, narrowed to the components this application uses. `package-lock.json` records the resolved versions. Build uses Utoopack as in the upstream v6 template. No old Vite shell is included.

## 3D/2D Spatial Furniture & Walkthrough Adaptation

The procedural PBR furniture builder (`src/components/spatial/proceduralFurniture.ts`), architectural 2D SVG furniture symbol set (`src/components/spatial/Floorplan2D.tsx`), daylight/night lighting curve, and first-person walkthrough controller are adapted from [wy51ai/floorplan-3d](https://github.com/wy51ai/floorplan-3d) (MIT License, Copyright (c) 2026 wuyi; full license text preserved in [LICENSE.floorplan-3d](LICENSE.floorplan-3d)) and integrated with RenoFlow's FastAPI `spatial_plan_json` persistence, X-Ray concealed works layer, and root `DESIGN.md` Swiss Graphite visual system.
