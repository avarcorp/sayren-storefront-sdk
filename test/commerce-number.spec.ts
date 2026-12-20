import { describe, expect, it } from "vitest";
import { formatOrderNo, myOrderSchema, parseOrderNo } from "../src";

describe("번호 표기", () => {
  it("숫자를 4자리씩 하이픈으로 나눈다", () => {
    expect(formatOrderNo("26100284731592")).toBe("2610-0284-7315-92");
    expect(formatOrderNo(undefined)).toBe("");
  });

  it("표기를 숫자 번호로 되돌린다", () => {
    expect(parseOrderNo("2610-0284-7315-92")).toBe("26100284731592");
    expect(parseOrderNo("ord_1")).toBeNull();
  });

  it("옛 서버 응답(번호 필드 없음)은 null로 읽는다", () => {
    expect(myOrderSchema.shape.orderNo.parse(undefined)).toBeNull();
  });
});
