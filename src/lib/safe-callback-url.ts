export function getSafeCallbackUrl(search: string) {
  const callbackUrl = new URLSearchParams(search).get("callbackUrl");
  return callbackUrl?.startsWith("/") && !callbackUrl.startsWith("//") ? callbackUrl : "/dashboard";
}
