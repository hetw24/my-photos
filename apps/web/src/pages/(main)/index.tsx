// 调用色 /:
// (main) 组内的 index 路由。没有它,react-router 访问 "/" 匹配不到任何路由,
// layout(连同 AuthGate)不会挂载,门禁不跳 /login 且页面全黑。
//
// 注意:内容由 layout.sync.tsx 统一渲染(它已经渲染了 <PhotosRoot />),
// 这里必须留空,否则相册会被渲染两遍,页面上出现一整份重复的照片。
export const Component = () => null
