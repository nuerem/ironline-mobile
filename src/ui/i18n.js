// English strings double as keys. Keep saved settings, game state and controls locale-independent.
const storageKey = 'ironline.language';
export let zh = false;

function applyLanguage(locale) {
  zh = locale !== 'en';
  if (globalThis.document?.documentElement) {
    document.documentElement.lang = zh ? 'zh-CN' : 'en';
    document.title = zh ? 'Ironline — 战术射击' : 'Ironline — Tactical FPS';
  }
}

export function initLanguage() {
  let saved;
  try { saved = localStorage.getItem(storageKey); } catch { /* storage can be blocked */ }
  applyLanguage(saved);
}

export function toggleLanguage() {
  const next = zh ? 'en' : 'zh-CN';
  applyLanguage(next);
  try { localStorage.setItem(storageKey, next); } catch { /* keep the in-memory choice */ }
}

export function tr(text) {
  return zh && Object.hasOwn(strings, text) ? strings[text] : text;
}

const strings = {
  'TACTICAL SHOOTER': '战术射击',
  'Building level': '正在构建地图', 'Preparing routes': '正在准备路线',
  'Preparing characters': '正在加载角色', 'Compiling shaders': '正在编译着色器',
  'Preparing first frame': '正在准备首帧', Ready: '准备就绪',
  'Menu details': '菜单详情', 'SELECT MODE · KEYS 1–4': '选择模式 · 按 1–4 开始',
  'Team Deathmatch': '团队死斗', 'Two squads · first to 50': '两队对抗 · 率先击败 50 人获胜',
  'Depot Control': '仓库争夺', 'Hold the courtyard · 45s to win': '占领中庭累计 45 秒获胜',
  'Free For All': '个人混战', 'Every operator for themselves': '各自为战',
  'Shooting Range': '训练靶场', 'Moving targets · ∞ ammo': '移动靶 · 无限弹药',
  Gunsmith: '装备改装', 'Loadout & attachments': '更换装备和配件',
  Settings: '设置', 'Mouse · video · audio · bots': '鼠标 · 画面 · 声音 · 电脑玩家',
  Controls: '操作说明', 'Keys & field notes': '按键和游戏提示',
  Credits: '制作名单', 'Assets & licences': '素材和许可',
  Resume: '继续游戏', 'Back to the fight': '返回对局', 'Inspect weapon': '检视装备', 'End inspection': '结束检视',
  'Leave Match': '退出对局', 'Return to main menu': '返回主菜单', pause: '暂停', 'gunsmith while dead': '等待重生时改装',
  PAUSED: '已暂停', 'STARTING · ESC TO CANCEL': '启动中 · 按 Esc 取消',
  'MOUSE LOCK FAILED · CLICK AGAIN TO RETRY': '鼠标锁定失败 · 点击重试',
  'CANCELLED · SELECT MODE': '已取消 · 请选择模式', 'PREPARING MATCH · ESC TO CANCEL': '准备对局中 · 按 Esc 取消',
  'STILL LOADING · CLICK TO RETRY': '仍在加载 · 点击重试', 'MATCH FAILED TO LOAD · TRY AGAIN': '加载失败 · 请重试',
  'MATCH COMPLETE · PLAY AGAIN': '对局结束 · 再来一局',
  LVL: '等级', RECRUIT: '新兵', PRIVATE: '列兵', SPECIALIST: '专业兵', CORPORAL: '下士', SERGEANT: '中士',
  'STAFF SGT': '上士', LIEUTENANT: '中尉', CAPTAIN: '上尉', MAJOR: '少校', COLONEL: '上校', COMMANDER: '指挥官',
  Loadout: '当前装备', PRIMARY: '主武器', SECONDARY: '副武器', LETHAL: '投掷物',
  'No attachments': '无配件', 'Frag ×2': '破片手雷 ×2', 'Killstreak · UAV at 4': '连杀奖励 · 4 连杀获得无人机',
  Briefing: '对局简报', 'Ironline Depot': '铁路线仓库', Movement: '移动操作',
  Mouse: '鼠标', LMB: '左键', RMB: '右键', Move: '移动', Look: '转动视角', Fire: '开火', 'Aim down sights': '瞄准',
  'Sprint · double-tap tactical sprint · hold breath when scoped': '冲刺 · 双击战术冲刺 · 开镜时屏息',
  'Jump · vault · mantle': '跳跃 · 翻越 · 攀爬', 'Crouch · Slide while sprinting': '蹲下 · 冲刺时滑铲',
  'Go prone / get up': '趴下或起身', 'Walk quietly': '静步', 'Hold to lean left / right': '按住向左或向右侧身',
  'Reload (tactical keeps one chambered)': '换弹', 'Fire mode': '切换射击模式',
  'Primary / secondary (or wheel)': '切换主副武器（也可用滚轮）', 'Melee · backstab kills': '近战 · 背刺',
  'Frag grenade · hold to cook': '手雷 · 按住显示倒计时', 'Inspect weapon · tap again to lower': '检视装备 · 再按一次放下',
  'Toggle laser': '开关激光', 'Hold for the route map': '按住查看路线图', 'Scoreboard or range stats': '查看记分板或靶场统计',
  'Restart shooting range': '重新开始训练', 'Gunsmith while dead': '等待重生时改装', Pause: '暂停', 'Field notes': '游戏提示',

  'First-person guns': '第一人称武器模型', Optics: '瞄具', 'First-person arms & grip templates': '手臂模型和握姿模板',
  'First-person rifle animations': '第一人称动作', 'Fallback weapons & FP data': '备用模型和第一人称数据',
  Soldiers: '角色模型', 'Bot motion capture': '角色动作捕捉', 'Gunshots & foley': '枪声和拟音',
  'Impacts, footsteps, UI & explosion sounds': '撞击、脚步、界面和爆炸音效', 'Textures, props, HDRI, decals': '纹理、道具、环境贴图和贴花',
  Upscaling: '超分辨率', Fonts: '字体', 'Full list': '完整名单', 'See README.md › Credits & licences': '参见 README.md 的 Credits & licences 一节',

  Sensitivity: '鼠标灵敏度', 'ADS sens multiplier': '瞄准灵敏度倍率', 'Invert Y': '反转 Y 轴',
  'Toggle ADS': '点击切换瞄准', 'Hold to crouch': '按住蹲下', Video: '画面',
  'World FOV (16:9 horizontal)': '水平视野（16∶9）', 'Viewmodel FOV (vertical)': '手持模型垂直视野',
  Quality: '画质', Auto: '自动', Low: '低', Medium: '中', High: '高', Ultra: '极高',
  'Temporary graphics. Quality and upscaling reset when you reload.': '当前为临时画质，刷新后将恢复原画质和超分辨率设置。',
  'Reload after the match to apply the new texture resolution.': '对局结束后刷新页面以应用新的纹理分辨率。',
  'Upscaling (FSR 1)': '超分辨率（FSR 1）', Off: '关闭', Balanced: '均衡', Performance: '性能', Dynamic: '动态',
  'Sample GPU time': '采样 GPU 耗时', 'Include in local reports': '写入本地报告',
  'Includes game asset paths and timings. Saved locally only.': '报告包含游戏资源的相对路径和耗时，仅保存在本地。',
  'Scope rendering': '倍率镜渲染', 'FOV zoom': '视野缩放', 'Picture in picture': '画中画',
  'FOV zoom draws the world once. The 4×/8× view always uses FOV zoom.': '视野缩放只绘制一次场景，更省显卡资源。4× / 8× 变倍镜始终使用视野缩放。',
  'Rendering mode': '渲染模式', Lean: '精简', Full: '完整', 'Output limited': '已限制输出',
  'Adjust output resolution and effects to the quality preset.': '按画质档位控制输出分辨率和装饰特效。',
  'Limit output to 1600 × 900 and reduce decorative effects. Keeps gameplay feedback.': '输出最高约 1600 × 900，精简光影和天气特效，保留对局反馈。',
  'Use the selected quality without extra resolution or effect limits.': '按所选画质渲染，不额外限制输出分辨率或特效。',
  Sharpness: '锐度', 'Render resolution': '渲染分辨率', 'Render scale (FSR&nbsp;off&nbsp;only)': '渲染比例（关闭 FSR 时）',
  'Show FPS': '显示帧率', 'Dynamic resolution': '动态分辨率', 'On for Dynamic': '动态模式下常开',
  'Adaptive quality': '自适应画质', 'Requires Auto': '需使用自动画质', 'Reduce camera motion': '减少镜头晃动',
  'Graphics benchmark': '图形性能测试', 'Available between matches': '对局结束后可用', 'Run graphics benchmark': '开始性能测试',
  'Save local frame timings as JSON': '将本地帧耗时记录保存为 JSON', 'Save report': '保存报告', 'Crosshair colour': '准星颜色',
  Audio: '声音', 'Master volume': '主音量', Match: '对局', 'Bot difficulty': '电脑玩家难度',
  Recruit: '新手', Regular: '普通', Hardened: '困难', Veteran: '专家', 'Team size': '每队人数', 'Practice: invulnerable': '练习模式 · 无敌',
  'FSR Quality': 'FSR 画质', 'FSR Balanced': 'FSR 均衡', 'FSR Performance': 'FSR 性能', 'FSR Dynamic': 'FSR 动态',
  'FSR off': 'FSR 已关闭', Upscaled: '已放大', 'Software limit 1×': '软件渲染上限 1×',
  Simulation: '游戏模拟', Physics: '物理计算', 'Camera and effects': '镜头和特效', Rendering: '画面渲染',
  'Waiting for frame': '等待下一帧', 'Preparing loadout': '准备装备', 'Reading shader data': '读取着色器数据',
  'Preparing match': '准备对局', 'Game loop': '游戏主循环', 'Last stall': '上次卡顿', 'Unresponsive frame': '画面无响应', 'Match frame times': '对局帧耗时',

  Primary: '主武器', Secondary: '副武器', EQUIPPED: '已装备', None: '无',
  'Assault Rifle': '突击步枪', 'Battle Rifle': '战斗步枪', SMG: '冲锋枪', 'Marksman SMG': '精准冲锋枪',
  'Marksman Rifle': '精确射手步枪', 'Sniper Rifle': '狙击步枪', LMG: '轻机枪', Shotgun: '霰弹枪', Pistol: '手枪',
  optic: '瞄具', muzzle: '枪口', barrel: '枪管', underbarrel: '下挂', magazine: '弹匣', laser: '激光',
  'Iron Sights': '机械瞄具', 'Red Dot Sight': '红点瞄具', 'Holographic Sight': '全息瞄具',
  '1.5x Combat Scope': '1.5 倍镜', '2x Combat Scope': '2 倍镜', '2.5x Combat Scope': '2.5 倍镜',
  '3.5x Combat Scope': '3.5 倍镜', '8x Sniper Scope': '8 倍镜', Suppressor: '消音器', Compensator: '补偿器',
  'Flash Hider': '消焰器', 'Muzzle Brake': '制退器', 'Long Barrel': '长枪管', 'Short Barrel': '短枪管',
  'Vertical Foregrip': '垂直握把', 'Angled Grip': '斜角握把', Bipod: '两脚架', 'Extended Mag': '扩容弹匣', 'Fast Mag': '快速弹匣', 'Tac Laser': '战术激光',
  'Per pellet': '单颗伤害', Damage: '伤害', Falloff: '衰减距离', 'Burst rate': '点射射速', 'Fire rate': '射速',
  'ADS time': '瞄准时间', 'Recoil control': '后坐力控制', Mobility: '机动性', Magazine: '容量',
  'Per shell': '单发装填', 'Tac reload': '战术换弹', 'Empty reload': '空仓换弹', 'Pellet spread': '弹丸散布',
  'Hip spread': '腰射散布', 'ADS spread': '瞄准散布', Suppressed: '已消音',
  auto: '全自动', semi: '半自动', burst: '点射', bolt: '栓动', pump: '泵动',

  'TEAM DEATHMATCH': '团队死斗', 'FREE FOR ALL': '个人混战', 'DEPOT CONTROL': '仓库争夺', 'SHOOTING RANGE': '训练靶场',
  'UAV ONLINE': '无人机已上线', 'ENEMY POSITIONS REVEALED · 30s': '敌方位置已显示 · 持续 30 秒',
  WINNING: '领先', LOSING: '落后', VICTORY: '胜利', DEFEAT: '失败', DRAW: '平局', WIN: '胜利奖励', COMPLETION: '完赛奖励',
  'Your match': '本局表现', Scoreboard: '记分板', OPERATOR: '玩家', SCORE: '得分', K: '击败', D: '死亡', A: '助攻',
  PING: '延迟', 'K/D': '击杀比', KILLS: '击败', DEATHS: '死亡', ACCURACY: '命中率', HEADSHOTS: '爆头',
  'BEST STREAK': '最高连杀', ASSISTS: '助攻', DAMAGE: '伤害', FRIENDLY: '我方', ENEMY: '敌方', YOU: '你', You: '你', LEADER: '第一名',
  'No medals this time — chain kills, land headshots and break streaks to earn them.': '本局未获得勋章。连杀、爆头或终结对手的连杀都能赢得勋章。',
  HEADSHOT: '爆头', Headshot: '爆头', 'DOUBLE KILL': '双杀', 'TRIPLE KILL': '三杀', 'MULTI KILL': '多杀', LONGSHOT: '远距离击败',
  HUMILIATION: '近战高手', 'FRAG OUT': '爆破高手', BUZZKILL: '终结连杀', 'FIRST BLOOD': '首杀', REVENGE: '复仇',
  'KILLSTREAK ×3': '连杀 ×3', 'MERCILESS ×5': '势如破竹 ×5', 'UNSTOPPABLE ×10': '势不可挡 ×10',
  'ENEMY KILLED': '击败敌人', MELEE: '近战', Melee: '近战', 'Frag Grenade': '破片手雷', 'Fall damage': '坠落伤害', FRAG: '手雷', FALL: '坠落', ASSIST: '助攻',
  RESET: '重置', STREAK: '连杀', Inspect: '检视', 'KILLER HEALTH': '对手剩余生命值',
  'Mouse or arrow keys to look · Esc to pause': '移动鼠标或按方向键转动视角 · 按 Esc 暂停',
  RELOAD: '换弹', 'NO AMMO': '弹药耗尽', 'LOW AMMO': '弹药不足', 'LAST MAG': '最后一匣',
  'YOU DIED': '你已阵亡', 'ELIMINATED BY': '击败你的是', 'DEPLOYING…': '准备重生…', COOKING: '倒计时',
  TDM: '团队死斗', FFA: '个人混战', Scoring: '得分中', 'In zone': '区域内', open: '无人占领',
  friendly: '我方占领', enemy: '敌方占领', contested: '争夺中', inside: '区域内',
  HITS: '命中', PTS: '得分', Shots: '射击次数', Hits: '命中次数', Misses: '未命中', Accuracy: '命中率',
  'Hit streak': '连续命中', 'Best streak': '最高连中', 'Center hits': '命中靶心', 'Moving hits': '命中移动靶',
  'RESET STATS': '重置统计', 'MOVING BULLSEYE': '命中移动靶心', BULLSEYE: '命中靶心', 'TARGET HIT': '命中目标', 'MOVING TARGET HIT': '命中移动靶',
  'Ironline Depot route map': '铁路线仓库路线图', '↑ North up': '↑ 上北', Courtyard: '中庭', Door: '门', 'Vault window': '可翻越的窗户',
  Stairs: '楼梯', Ramp: '坡道', 'Raised area': '高台', Crossover: '连接通道', 'Team spawn': '队伍出生点',
  'Route start': '路线起点', 'Office upper floor': '办公楼二层', Release: '松开', 'to close': '关闭地图',
  N: '北', NE: '东北', E: '东', SE: '东南', S: '南', SW: '西南', W: '西', NW: '西北',

  'Graphics connection lost': '图形连接已断开', 'Graphics startup timed out': '图形启动超时', 'Game interrupted': '游戏中断',
  'The browser lost its WebGL context.': '浏览器已丢失 WebGL 上下文。', 'The browser took too long to prepare the graphics shaders.': '浏览器准备着色器的时间过长。',
  'Several frames failed in a row. Retry to continue.': '连续多帧渲染失败，请重试以继续游戏。',
  ' Try Low for one session or reload with your usual settings.': '可临时切换到低画质，或使用原设置重新加载。',
  ' Reloading ends this match.': '重新加载将结束本局。', 'Error details': '错误详情', Retry: '重试', 'Reload on Low': '用低画质重载',
  'Reload game': '重新加载游戏', 'A temporary Low retry is unavailable here. Reload with your usual settings.': '无法临时使用低画质，请使用原设置重新加载。',
  'Graphics adjusted for performance — change in Settings': '已自动调整画质以提升流畅度，可在设置中更改',

  'Baseline (current settings)': '基准（当前设置）', 'No N8AO (ambient occlusion)': '关闭环境光遮蔽', 'No god rays': '关闭体积光',
  'No bloom / lens': '关闭泛光和镜头效果', 'Shadows off': '关闭阴影', 'Shadow map 1024': '阴影贴图 1024',
  'Shadow map 1024 + 1-tap PCF': '阴影贴图 1024 和单次 PCF 采样', 'No light probe / viewmodel sun shadow': '关闭光照探针和手持模型日光阴影',
  'Light pool 2': '光源数量 2', 'No scope PiP': '关闭瞄具画中画', 'Material cohesion (applyUnify) off': '关闭材质统一处理',
  'Material cohesion lite': '精简材质统一处理', 'Fog shader off': '关闭雾效', 'Render scale 0.5': '渲染比例 0.5',
  'SMAA off': '关闭 SMAA', 'Transparent particles off': '关闭透明粒子', 'Data-texture upload ring ON (A/B)': '开启数据纹理环形上传（A/B）',
  'Low preset features': '低画质预设', 'Everything above off': '关闭以上所有效果',
  'The benchmark tab was hidden. Keep it visible and run the benchmark again.': '测试标签页已隐藏，请保持页面可见并重新测试。',
  'The graphics context was lost during the benchmark.': '测试时图形连接断开。', 'Benchmark cancelled.': '测试已取消。',
  'Benchmark interrupted. Run it again in a visible tab.': '测试中断，请保持标签页可见并重新测试。',
  'Resolution changed during the benchmark. Rerun it at a stable window size.': '测试中分辨率发生变化，请保持窗口大小不变并重新测试。',
  'Some steps missed views. Their frame times are excluded from comparisons.': '部分步骤缺少视角，已从帧耗时比较中排除。',
  'With 100 or fewer samples, p99 is the longest frame. With 20 or fewer, p95 is too.': '样本数不超过 100 时，p99 为最长帧耗时。不超过 20 时，p95 也是如此。',
  'GPU times are hidden where queries failed or omitted frames.': '查询失败或数据不完整时，GPU 耗时将隐藏。',
  ' (partial)': '（不完整）', 'No samples': '没有样本', 'Missed ': '未采集到 ', median: '中位数', max: '最大值',
  'GPU timing unavailable': 'GPU 计时不可用', samples: '个样本', 'timer reset': '计时器重置', pending: '项待处理',
  'invalid or incomplete': '数据无效或不完整', 'GPU timing omitted': '已略过 GPU 计时', 'Game update': '游戏更新',
  draws: '次绘制', programs: '个着色程序', 'Mean ms (frames)': '平均耗时 ms（帧数）',
  'Slowest frames · interval / game update / wait for next callback': '最慢帧 · 帧间隔 / 游戏更新 / 等待下一次回调',
  'GPU time per pass': '各渲染阶段的 GPU 耗时', 'Ironline graphics benchmark': 'Ironline 图形性能测试',
  'Copy results': '复制结果', Close: '关闭', 'Device and settings': '设备和设置', Copied: '已复制', 'Copy failed': '复制失败',
  courtyard: '中庭', sun: '阳光', warehouse: '仓库', containers: '集装箱区', scope: '开镜',
  off: '关闭', quality: '画质', balanced: '均衡', performance: '性能', dynamic: '动态',
};
