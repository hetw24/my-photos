/**
 * Google Apps Script:每小时检查一次 Drive 照片文件夹,有新增/删除/修改就通知 GitHub 同步。
 *
 * 用法(只需一次):
 * 1. 打开 https://script.google.com 新建项目,把本文件内容整个粘贴进去,保存。
 * 2. 左侧「项目设置」→「脚本属性」添加三项:
 *      FOLDER_ID     照片根文件夹 ID(Drive 文件夹网址 folders/ 后面那串)
 *      GITHUB_REPO   仓库,如 hetw24/my-photos
 *      GITHUB_TOKEN  GitHub 细粒度令牌:只选这个仓库,权限 Contents = Read and write
 * 3. 顶部函数下拉选 setup,点「运行」,按提示授权。之后每小时自动检查。
 *
 * 只有文件夹内容真的变了才会触发 GitHub Actions,不浪费 Actions 分钟数。
 *
 * 排查:加了照片却没同步?函数下拉选 testNotify 点「运行」,看下方日志:
 *   204 = 正常;401 = 令牌错或过期;404 = 令牌没勾这个仓库 / GITHUB_REPO 写错;403 = 令牌缺 Contents 写权限。
 *   左侧「触发器」里应能看到 checkDrive 每小时一次,「执行」里能看到每次运行记录。
 */

function setup() {
  ScriptApp.getProjectTriggers().forEach(function (trigger) {
    if (trigger.getHandlerFunction() === 'checkDrive') {
      ScriptApp.deleteTrigger(trigger)
    }
  })
  ScriptApp.newTrigger('checkDrive').timeBased().everyHours(1).create()
  // 先记录一次当前状态,避免第一次运行就触发同步
  PropertiesService.getScriptProperties().setProperty('FINGERPRINT', fingerprint_())
  Logger.log('已设置:每小时检查一次')
}

/** 手动测试:不管有没有变化,立刻通知 GitHub 同步一次 */
function testNotify() {
  var code = notify_()
  Logger.log(code === 204 ? '成功:已通知 GitHub,去仓库 Actions 页看 Sync Photos' : '失败,见上一行错误码')
}

function checkDrive() {
  var props = PropertiesService.getScriptProperties()
  var current = fingerprint_()
  if (current === props.getProperty('FINGERPRINT')) {
    Logger.log('没有变化')
    return
  }
  if (notify_() === 204) {
    props.setProperty('FINGERPRINT', current)
    Logger.log('检测到变化,已通知 GitHub 同步')
  }
}

function notify_() {
  var props = PropertiesService.getScriptProperties()
  var response = UrlFetchApp.fetch('https://api.github.com/repos/' + props.getProperty('GITHUB_REPO') + '/dispatches', {
    method: 'post',
    contentType: 'application/json',
    headers: {
      Authorization: 'Bearer ' + props.getProperty('GITHUB_TOKEN'),
      Accept: 'application/vnd.github+json',
    },
    payload: JSON.stringify({ event_type: 'drive-changed' }),
    muteHttpExceptions: true,
  })
  var code = response.getResponseCode()
  if (code !== 204) {
    // 不更新指纹,下个小时会再试
    Logger.log('通知 GitHub 失败:' + code + ' ' + response.getContentText())
  }
  return code
}

/** 文件夹(含子文件夹)里所有文件的 ID + 修改时间 + 所在路径,算成一个摘要 */
function fingerprint_() {
  var folderId = PropertiesService.getScriptProperties().getProperty('FOLDER_ID')
  var entries = []
  walk_(DriveApp.getFolderById(folderId), '', entries)
  entries.sort()
  var digest = Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, entries.join('\n'), Utilities.Charset.UTF_8)
  return Utilities.base64Encode(digest)
}

function walk_(folder, path, entries) {
  var files = folder.getFiles()
  while (files.hasNext()) {
    var file = files.next()
    entries.push(path + '/' + file.getId() + '@' + file.getLastUpdated().getTime())
  }
  var folders = folder.getFolders()
  while (folders.hasNext()) {
    var sub = folders.next()
    walk_(sub, path + '/' + sub.getName(), entries)
  }
}
