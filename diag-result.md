## curl 详细诊断
106.75.4.117    STREAM 18158f42.uewaf.com
106.75.4.117    DGRAM  
106.75.4.117    RAW    
  % Total    % Received % Xferd  Average Speed  Time    Time    Time   Current
                                 Dload  Upload  Total   Spent   Left   Speed
  0      0   0      0   0      0      0      0                              0* Host jc.zhcw.com:443 was resolved.
* IPv6: (none)
* IPv4: 106.75.4.117
*   Trying 106.75.4.117:443...
* ALPN: curl offers h2,http/1.1
} [5 bytes data]
* TLSv1.3 (OUT), TLS handshake, Client hello (1):
} [1566 bytes data]
* SSL Trust Anchors:
*   CAfile: /etc/ssl/certs/ca-certificates.crt
*   CApath: /etc/ssl/certs
{ [5 bytes data]
* TLSv1.3 (IN), TLS handshake, Server hello (2):
{ [122 bytes data]
* TLSv1.3 (IN), TLS change cipher, Change cipher spec (1):
{ [1 bytes data]
* TLSv1.3 (IN), TLS handshake, Encrypted Extensions (8):
{ [25 bytes data]
* TLSv1.3 (IN), TLS handshake, Certificate (11):
{ [3940 bytes data]
* TLSv1.3 (IN), TLS handshake, CERT verify (15):
{ [264 bytes data]
* TLSv1.3 (IN), TLS handshake, Finished (20):
{ [52 bytes data]
* TLSv1.3 (OUT), TLS change cipher, Change cipher spec (1):
} [1 bytes data]
* TLSv1.3 (OUT), TLS handshake, Finished (20):
} [52 bytes data]
* SSL connection using TLSv1.3 / TLS_AES_256_GCM_SHA384 / x25519 / RSASSA-PSS
* ALPN: server accepted http/1.1
* Server certificate:
*   subject: C=CN; ST=北京市; L=北京市; O=北京世纪中彩网络技术有限公司; CN=*.zhcw.com
*   start date: Dec 17 03:15:18 2025 GMT
*   expire date: Jan 18 03:15:17 2027 GMT
*   issuer: C=BE; O=GlobalSign nv-sa; CN=GlobalSign RSA OV SSL CA 2018
*   Certificate level 0: Public key type RSA (2048/112 Bits/secBits), signed using sha256WithRSAEncryption
*   Certificate level 1: Public key type RSA (2048/112 Bits/secBits), signed using sha256WithRSAEncryption
*   Certificate level 2: Public key type RSA (2048/112 Bits/secBits), signed using sha256WithRSAEncryption
*   subjectAltName: "jc.zhcw.com" matches cert's "*.zhcw.com"
* SSL certificate verified via OpenSSL.
* Established connection to jc.zhcw.com (106.75.4.117 port 443) from 10.1.0.127 port 41258 
* using HTTP/1.x
} [5 bytes data]
> GET /port/client_json.php?transactionType=10001001&lotteryId=281&issueCount=3&type=0&pageNum=1&pageSize=3 HTTP/1.1
> Host: jc.zhcw.com
> User-Agent: curl/8.18.0
> Accept: */*
> Referer: https://www.zhcw.com/kjxx/dlt/
> 
* Request completely sent off
{ [5 bytes data]
* TLSv1.3 (IN), TLS handshake, Newsession Ticket (4):
{ [265 bytes data]
* TLSv1.3 (IN), TLS handshake, Newsession Ticket (4):
{ [265 bytes data]
* Recv failure: Connection reset by peer
* OpenSSL SSL_read: Connection reset by peer, errno 104

* closing connection #0
curl: (56) Recv failure: Connection reset by peer
# 网络诊断 2026-12-01T06:49:44.561Z

## 体彩官网API
- status: 567
- time: 2458ms
- type: text/html; charset=UTF-8
- len: 7072
- body: `<!doctype html><html lang=zh-CN><meta charset=UTF-8><meta content="width=device-width,initial-scale=1" name=viewport><title></title><style>*{margin:0;padding:0;box-sizing:border-bo`

## 体彩官网API(裸UA)
- status: 567
- time: 1849ms
- type: text/html; charset=UTF-8
- len: 7071
- body: `<!doctype html><html lang=zh-CN><meta charset=UTF-8><meta content="width=device-width,initial-scale=1" name=viewport><title></title><style>*{margin:0;padding:0;box-sizing:border-bo`

## 体彩官网API(curl UA)
- status: 567
- time: 1644ms
- type: text/html; charset=UTF-8
- len: 7072
- body: `<!doctype html><html lang=zh-CN><meta charset=UTF-8><meta content="width=device-width,initial-scale=1" name=viewport><title></title><style>*{margin:0;padding:0;box-sizing:border-bo`

## 体彩官网API(无UA)
- status: 567
- time: 1144ms
- type: text/html; charset=UTF-8
- len: 7071
- body: `<!doctype html><html lang=zh-CN><meta charset=UTF-8><meta content="width=device-width,initial-scale=1" name=viewport><title></title><style>*{margin:0;padding:0;box-sizing:border-bo`

## 17500数据
- status: 429
- time: 1067ms
- type: null
- len: 0
- body: ``

## 网易彩票
- ERROR: TypeError: fetch failed / cause: UND_ERR_CONNECT_TIMEOUT
- time: 10490ms

## 中彩网详情
- status: 200
- time: 1131ms
- type: text/html; charset=UTF-8
- len: 27525
- body: ` <!DOCTYPE html> <html lang="zh-CN"> <head> <meta charset="UTF-8"/> <meta http-equiv="X-UA-Compatible" content="IE=edge"/> <meta name="keywords" content=""/> <meta name="descriptio`

## 新浪走势120
- status: 200
- time: 3082ms
- type: text/html; charset=utf-8
- len: 238947
- body: `<html> <head> <meta charset="utf-8"> <title>大乐透综合走势图近120期_大乐透走势图_新浪彩票</title> <meta name="keywords" content="大乐透综合走势近120期,大乐透综合走势图,大乐透走势图,大乐透开奖结果"> <meta name="description`

## Jina读体彩
- status: 200
- time: 2810ms
- type: text/plain; charset=utf-8
- len: 589
- body: `Title: Access Restricted URL Source: https://webapi.sporttery.cn/gateway/lottery/getHistoryPageListV1.qry?gameNo=85&provinceId=0&pageSize=3&isVerify=1&pageNo=1 Warning: Target UR`

## allorigins代理
- status: 520
- time: 13222ms
- type: text/html; charset=UTF-8
- len: 7366
- body: `<!DOCTYPE html> <!--[if lt IE 7]> <html class="no-js ie6 oldie" lang="en-US"> <![endif]--> <!--[if IE 7]> <html class="no-js ie7 oldie" lang="en-US"> <![endif]--> <!--[if IE 8]>`

## codetabs代理
- status: 522
- time: 19606ms
- type: text/html; charset=UTF-8
- len: 7250
- body: `<!DOCTYPE html> <!--[if lt IE 7]> <html class="no-js ie6 oldie" lang="en-US"> <![endif]--> <!--[if IE 7]> <html class="no-js ie7 oldie" lang="en-US"> <![endif]--> <!--[if IE 8]>`

## corsfix代理
- status: 400
- time: 127ms
- type: application/json
- len: 291
- body: `{ "corsfix_error": "invalid_origin", "message": "Request is missing a valid Origin header", "if_you_are_admin": "Ensure requests are made from browser JavaScript (fetch/AJAX)`

## corsproxy.io
- status: 401
- time: 97ms
- type: application/json
- len: 81
- body: `{"error":"A valid API key is required. Get one at https://console.corsproxy.io/"}`

## 百度(对照)
- status: 200
- time: 1428ms
- type: text/html
- len: 16827
- body: `<!DOCTYPE html> <html> <head> <meta http-equiv="Content-Type" content="text/html; charset=UTF-8" /> <meta http-equiv="X-UA-Compatible" content="IE=edge,chrome=1" /> <me`

## GitHub(对照)
- status: 200
- time: 107ms
- type: application/json; charset=utf-8
- len: 2396
- body: `{ "current_user_url": "https://api.github.com/user", "current_user_authorizations_html_url": "https://github.com/settings/connections/applications{/client_id}", "authorizatio`

