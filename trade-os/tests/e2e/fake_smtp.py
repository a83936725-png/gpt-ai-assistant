# 本機測試用的假寄信伺服器（127.0.0.1:587，帳號 robot@example.test／密碼 rightpass123），收到的信寫到指定檔案。只給 tests/e2e/mail-flow.mjs 用。
import asyncio, json, sys, time
from aiosmtpd.controller import Controller
from aiosmtpd.smtp import AuthResult, LoginPassword

OUT = sys.argv[1]
class Auth:
    def __call__(self, server, session, envelope, mechanism, auth_data):
        ok = isinstance(auth_data, LoginPassword) and auth_data.login == b'robot@example.test' and auth_data.password == b'rightpass123'
        return AuthResult(success=ok, handled=False)
class Handler:
    async def handle_DATA(self, server, session, envelope):
        with open(OUT, 'a') as f:
            f.write(json.dumps({'from': envelope.mail_from, 'to': envelope.rcpt_tos, 'size': len(envelope.content), 'head': envelope.content.decode('utf8','replace')[:600]}) + '\n')
        return '250 OK'
c = Controller(Handler(), hostname='127.0.0.1', port=587, authenticator=Auth(), auth_require_tls=False, auth_exclude_mechanism=['CRAM-MD5'])
c.start()
print('smtp up', flush=True)
while True: time.sleep(3600)
