# Sayren Storefront SDK

TypeScript로 세이렌 스토어의 카테고리와 상품을 조회하고, 장바구니부터 결제까지 구매 흐름을 구현하는 SDK입니다. 요청과 응답은 Zod 스키마로 검증합니다.

[npm 패키지](https://www.npmjs.com/package/@sayren/storefront-sdk) · [개발자 문서](https://docs.sayren.io) · [스토어 예제](https://github.com/avarcorp/sayren-examples)

## 첫 요청 보내기

```sh
npm install @sayren/storefront-sdk
```

아래 예제는 Node.js에서 실행합니다. 환경 변수 `SAYREN_STORE_CODE`에 실제 상점 코드를 지정하세요. 기본 API 주소는 `https://api.sayren.io`입니다.

```ts
import { ApiError, createStorefrontClient } from "@sayren/storefront-sdk";

const storeCode = process.env.SAYREN_STORE_CODE;
if (!storeCode) throw new Error("SAYREN_STORE_CODE를 설정하세요.");

const client = createStorefrontClient({ storeCode });
try {
  const categories = await client.catalog.listCategories();
  console.log(categories);
} catch (error) {
  if (!(error instanceof ApiError)) throw error;
  console.error(error.status, error.code, error.traceId);
  process.exitCode = 1;
}
```

## 모듈 선택

| 가져올 경로                        | 주요 기능                           | 예제                                                             |
| ---------------------------------- | ----------------------------------- | ---------------------------------------------------------------- |
| `@sayren/storefront-sdk`           | API 클라이언트, 스키마, 구매자 세션 | [클라이언트](test/client.spec.ts) · [세션](test/session.spec.ts) |
| `@sayren/storefront-sdk/auth`      | 회원 로그인과 소셜 인증             | [인증](test/auth.spec.ts)                                        |
| `@sayren/storefront-sdk/payments`  | 브라우저 결제창과 복귀 처리         | [결제](test/payments-module.spec.ts)                             |
| `@sayren/storefront-sdk/analytics` | 방문 분석과 사용자 동의             | [방문 분석](test/analytics.spec.ts)                              |
| `@sayren/storefront-sdk/server`    | 세이렌 호스팅의 서버 측 세션 전달   | [서버 모듈](src/server/index.ts)                                 |

서버 모듈은 서버 코드에서만 사용하세요. 구매자 토큰이나 결제 정보를 로그와 이슈에 포함하지 마세요.

## 로컬 개발

Node.js 24와 npm을 사용합니다. 테스트에는 실제 상점 계정이나 결제 키가 필요하지 않습니다.

```sh
npm ci --ignore-scripts
npm run check
node scripts/check-exports.mjs
```

검사 순서는 Biome, 타입 검사, Vitest, 빌드입니다. 마지막 명령은 빌드한 다섯 모듈의 진입점을 확인합니다.

[기여 방법](CONTRIBUTING.md)을 참고하세요. 이 저장소는 소스와 테스트를 관리하며 npm 배포는 별도 릴리스 절차에서 진행합니다.

## 라이선스

이 저장소의 소스 코드는 [Apache License 2.0](LICENSE)에 따라 사용할 수 있습니다.
