// Parts of Node that nobody pays for before they are used. An import of `node:http` takes 15 ms, because it
// reads every name in there and one of them brings in a second HTTP library. All three take 20, which every
// command that opens a page and every test worker used to wait for.
export const http = () => process.getBuiltinModule('node:http')
export const https = () => process.getBuiltinModule('node:https')
export const tls = () => process.getBuiltinModule('node:tls')
