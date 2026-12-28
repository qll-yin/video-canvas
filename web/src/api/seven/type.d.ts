/** 管理后台的接入状态，不包含任何凭证。 */
export interface SevenConnection {
  origin: string;
  enabled: boolean;
  revision: number;
  has_secret: boolean;
  can_store_secret: boolean;
}
/** 超级管理员保存接入设置时重新验证身份。 */
export interface SevenConnectionUpdate {
  origin: string;
  enabled: boolean;
  revision: number;
  secret: string;
  password: string;
}

/** 后端配置的 7Code 计价单位，不预设币种。 */
export interface SevenConfig {
  /** 网关站点，空串表示未启用 */
  origin: string;
  /** 每单位所需网关额度 */
  unit_cost: number;
  /** 每单位到账积分 */
  unit_credits: number;
  /** 后台指定计价单位名称 */
  label: string;
}
/** 兑换记录 */
export interface SevenOrder {
  /** 幂等订单号 */
  id: string;
  /** 扣款单位数量 */
  amount: number;
  /** 入账积分 */
  credits: number;
  /** 网关额度 */
  quota: number;
  /** 自动或手动 */
  automatic: boolean;
  /** 订单结果 */
  status: "pending" | "paid" | "insufficient" | "denied";
  /** 下单秒时间戳 */
  created: number;
}
/** 自动兑换规则 */
export interface SevenPolicy {
  /** 每次扣款 */
  amount: number;
  /** 低于多少积分 */
  threshold: number;
  /** 每日扣款上限 */
  daily: number;
}
/** 两端账户关联状态 */
export interface SevenWallet extends SevenConfig, SevenPolicy {
  /** 网关用户编号，缺失时未绑定 */
  subject?: number;
  /** 额度查询不可用时为 null */
  quota: number | null;
  /** 当前网关是否允许支付 */
  payments: boolean;
  /** 是否持有近期验证凭证 */
  verified: boolean;
  /** 最近兑换记录 */
  orders: SevenOrder[] | null;
}
