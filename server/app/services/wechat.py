import httpx


class WechatLoginError(Exception):
    pass


async def exchange_code(*, code: str, app_id: str, app_secret: str,
                        base_url: str, timeout_seconds: float) -> dict[str, str]:
    """Exchange a wx.login code without retaining the returned session_key."""
    url = base_url.rstrip("/") + "/sns/jscode2session"
    try:
        async with httpx.AsyncClient(timeout=timeout_seconds) as client:
            response = await client.get(url, params={
                "appid": app_id,
                "secret": app_secret,
                "js_code": code,
                "grant_type": "authorization_code",
            })
    except httpx.HTTPError as exc:
        raise WechatLoginError("微信登录服务暂时不可达") from exc
    if response.status_code != 200:
        raise WechatLoginError("微信登录服务返回异常状态")
    try:
        payload = response.json()
    except ValueError as exc:
        raise WechatLoginError("微信登录服务返回了无效响应") from exc
    if not isinstance(payload, dict):
        raise WechatLoginError("微信登录服务返回了无效响应")
    if payload.get("errcode"):
        raise WechatLoginError(f"微信登录失败（{payload.get('errcode')}）")
    openid = payload.get("openid")
    if not isinstance(openid, str) or not openid:
        raise WechatLoginError("微信登录响应缺少 openid")
    return {"openid": openid}
