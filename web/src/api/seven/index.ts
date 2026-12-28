import service from "@/utils/requests/service";
import type { LoginResponse } from "@/api/auth";
import type {
  SevenConnection,
  SevenConnectionUpdate,
  SevenConfig,
  SevenOrder,
  SevenPolicy,
  SevenWallet,
} from "./type";
import { SEVEN_PROOF } from "@/utils/seven";

/** 读取快捷登录配置。@returns 已脱敏的接入信息 */
export const getSevenConnection = () => service.get<SevenConnection>("/admin/settings/seven");
/** 更新站点及凭证。@param data 接入参数及管理员验证信息 @returns 当前接入状态 */
export const saveSevenConnection = (data: SevenConnectionUpdate) =>
  service.put<SevenConnection>("/admin/settings/seven", data);

/** 获取登录与兑换配置。@returns 未启用时 origin 为空 */
export const sevenConfig = () => service.get<SevenConfig>("/seven/config");
/** 保存站点兑换比例。@param expected 原报价 @param credits 每单位积分 @returns 生效报价 */
export const updateSevenRate = (expected: number, credits: number) =>
  service.put<SevenConfig>("/admin/settings/seven-rate", { expected, unit_credits: credits });

/** 兑换授权码。@param action 是否登录或更新已有绑定 @param data 一次性校验值 @returns 画布登录结果与短效授权 */
export function sevenAuth(
  action: "login" | "bind" | "verify",
  data: { code: string; verifier: string; password?: string },
) {
  return service.post<{ login?: LoginResponse; proof: string }>(
    action === "login" ? "/seven/login" : "/seven/bind",
    data,
  );
}
const proof = () => sessionStorage.getItem(SEVEN_PROOF) ?? "";
const rate = (cfg: SevenConfig) => ({
  unit_cost: cfg.unit_cost,
  unit_credits: cfg.unit_credits,
  proof: proof(),
});
/** 查询余额。@returns 账户绑定和最近订单 */
export const sevenWallet = () => service.post<SevenWallet>("/seven/wallet", { proof: proof() });
/** 提交兑换。@param cfg 报价 @param id 业务单号 @param amount 整单位金额 @returns 订单状态 */
export const sevenBuy = (cfg: SevenConfig, id: string, amount: number) =>
  service.post<SevenOrder>("/seven/buy", { ...rate(cfg), id, amount });
/** 保存自动兑换规则。@param cfg 报价 @param policy 全零表示关闭 */
export const sevenPolicy = (cfg: SevenConfig, policy: SevenPolicy) =>
  service.post<null>("/seven/policy", { ...rate(cfg), ...policy });
