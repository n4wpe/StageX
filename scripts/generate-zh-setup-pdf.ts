import fs from 'node:fs';
import path from 'node:path';
import PDFDocument from 'pdfkit';

const ROOT_DIR = process.cwd();
const OUTPUT_DIR = path.join(ROOT_DIR, 'public', 'docs');
const OUTPUT_PDF = path.join(OUTPUT_DIR, 'StageX-Setup-Guide-ZH.pdf');
const LOGO_PATH = path.join(ROOT_DIR, 'public', 'sx.png');

const PAGE_W = 595.28; // A4 width in pt
const PAGE_H = 841.89; // A4 height in pt
const MARGIN = 42;
const CONTENT_W = PAGE_W - MARGIN * 2;

const COLORS = {
  navy: '#0F172A',
  navyLight: '#1E293B',
  amber: '#D97706',
  amberBg: '#FFFBEB',
  amberBorder: '#F59E0B',
  blue: '#0284C7',
  blueBg: '#F0F9FF',
  blueBorder: '#38BDF8',
  emerald: '#059669',
  emeraldBg: '#ECFDF5',
  emeraldBorder: '#34D399',
  rose: '#E11D48',
  roseBg: '#FFF1F2',
  roseBorder: '#FB7185',
  slate900: '#0F172A',
  slate700: '#334155',
  slate500: '#64748B',
  slate300: '#CBD5E1',
  slate200: '#E2E8F0',
  slate100: '#F1F5F9',
  slate50: '#F8FAFC',
  white: '#FFFFFF',
};

function findFont(candidates: string[]): string | null {
  for (const candidate of candidates) {
    if (candidate && fs.existsSync(candidate)) {
      return candidate;
    }
  }
  return null;
}

function resolveFonts(): { regular: string; bold: string; mono: string } {
  const regular = findFont([
    '/tmp/NotoSansSC-StaticRegular.otf',
    '/tmp/NotoSansSC-Regular.ttf',
    'C:\\Windows\\Fonts\\msyh.ttf',
    'C:\\Windows\\Fonts\\simhei.ttf',
    '/usr/share/fonts/opentype/unifont/unifont.otf',
  ]);

  const bold = findFont([
    '/tmp/NotoSansSC-Bold.ttf',
    '/tmp/NotoSansSC-Regular.ttf',
    'C:\\Windows\\Fonts\\msyhbd.ttf',
    'C:\\Windows\\Fonts\\simhei.ttf',
    '/usr/share/fonts/opentype/unifont/unifont.otf',
  ]);

  const mono = findFont([
    '/usr/share/fonts/truetype/dejavu/DejaVuSansMono.ttf',
    '/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf',
    'C:\\Windows\\Fonts\\consola.ttf',
    regular || '',
  ]);

  if (!regular || !bold) {
    throw new Error(
      'No Chinese font found. Please ensure a Simplified Chinese TTF/OTF font is available.',
    );
  }

  return { regular, bold, mono: mono || regular };
}

type PdfDoc = InstanceType<typeof PDFDocument>;

class GuideBuilder {
  doc: PdfDoc;
  y = MARGIN;
  pageNum = 0;

  constructor(private readonly fonts: { regular: string; bold: string; mono: string }) {
    this.doc = new PDFDocument({
      size: 'A4',
      margin: 0,
      autoFirstPage: false,
      info: {
        Title: 'StageX HUD 零基础新手安装与使用教程（中文版）',
        Author: 'StageX Broadcast Suite',
        Subject: 'CS2 Broadcast HUD Setup Guide for Beginners',
      },
    });
    this.doc.registerFont('ZH', this.fonts.regular);
    this.doc.registerFont('ZHB', this.fonts.bold);
    this.doc.registerFont('MONO', this.fonts.mono);
  }

  addPage(headerTitle?: string) {
    this.doc.addPage({ size: 'A4', margin: 0 });
    this.pageNum += 1;

    // Subtle page background
    this.doc.rect(0, 0, PAGE_W, PAGE_H).fill(COLORS.white);

    if (headerTitle) {
      // Top running header bar
      this.doc.rect(0, 0, PAGE_W, 44).fill(COLORS.navy);
      this.doc.rect(0, 44, PAGE_W, 3).fill(COLORS.amber);

      this.doc
        .font('ZHB')
        .fontSize(10.5)
        .fillColor(COLORS.amber)
        .text('STAGEX HUD', MARGIN, 15, { continued: true })
        .font('ZH')
        .fillColor('#CBD5E1')
        .text(`   |   ${headerTitle}`);

      this.doc
        .font('ZH')
        .fontSize(9)
        .fillColor('#94A3B8')
        .text(`第 ${this.pageNum} 页`, PAGE_W - MARGIN - 60, 16, {
          width: 60,
          align: 'right',
        });

      this.y = 64;
    } else {
      this.y = MARGIN;
    }

    // Footer bar on every page
    this.doc
      .moveTo(MARGIN, PAGE_H - 34)
      .lineTo(PAGE_W - MARGIN, PAGE_H - 34)
      .lineWidth(0.75)
      .strokeColor(COLORS.slate200)
      .stroke();

    this.doc
      .font('ZH')
      .fontSize(8.2)
      .fillColor(COLORS.slate500)
      .text(
        'StageX HUD · CS2 职业赛事级直播覆层系统 · 零基础中文保姆级教程',
        MARGIN,
        PAGE_H - 25,
        { width: CONTENT_W - 70 },
      );

    this.doc
      .font('ZH')
      .fontSize(8.2)
      .fillColor(COLORS.slate500)
      .text(`Page ${this.pageNum}`, PAGE_W - MARGIN - 60, PAGE_H - 25, {
        width: 60,
        align: 'right',
      });
  }

  ensureSpace(neededHeight: number, headerTitle: string) {
    if (this.y + neededHeight > PAGE_H - 52) {
      this.addPage(headerTitle);
    }
  }

  drawStepHeader(stepNum: string, title: string, subtitle: string, badgeColor = COLORS.amber) {
    const startY = this.y;

    // Number pill
    this.doc.roundedRect(MARGIN, startY, 54, 26, 6).fill(badgeColor);
    this.doc
      .font('ZHB')
      .fontSize(11)
      .fillColor(COLORS.white)
      .text(`第 ${stepNum} 步`, MARGIN, startY + 6, { width: 54, align: 'center' });

    // Title
    this.doc
      .font('ZHB')
      .fontSize(15.5)
      .fillColor(COLORS.navy)
      .text(title, MARGIN + 64, startY + 1, { width: CONTENT_W - 64 });

    // Subtitle
    this.doc
      .font('ZH')
      .fontSize(9.5)
      .fillColor(COLORS.slate500)
      .text(subtitle, MARGIN + 64, startY + 21, { width: CONTENT_W - 64 });

    this.y = startY + 42;
    this.doc
      .moveTo(MARGIN, this.y)
      .lineTo(PAGE_W - MARGIN, this.y)
      .lineWidth(1)
      .strokeColor(COLORS.slate200)
      .stroke();
    this.y += 12;
  }

  drawParagraph(text: string, opts?: { size?: number; color?: string; bold?: boolean; indent?: number; gapAfter?: number }) {
    const size = opts?.size ?? 10;
    const indent = opts?.indent ?? 0;
    const width = CONTENT_W - indent;
    this.doc
      .font(opts?.bold ? 'ZHB' : 'ZH')
      .fontSize(size)
      .fillColor(opts?.color ?? COLORS.slate700)
      .text(text, MARGIN + indent, this.y, { width, lineGap: 4 });
    this.y = this.doc.y + (opts?.gapAfter ?? 8);
  }

  drawBullets(items: Array<{ lead: string; body: string }>, bulletColor = COLORS.amber) {
    for (const item of items) {
      const startY = this.y;
      this.doc.circle(MARGIN + 8, startY + 7, 3).fill(bulletColor);
      this.doc
        .font('ZHB')
        .fontSize(10)
        .fillColor(COLORS.navy)
        .text(item.lead, MARGIN + 18, startY, {
          width: CONTENT_W - 18,
          lineGap: 4,
          continued: Boolean(item.body),
        });
      if (item.body) {
        this.doc
          .font('ZH')
          .fontSize(10)
          .fillColor(COLORS.slate700)
          .text(item.body, { lineGap: 4 });
      }
      this.y = this.doc.y + 6;
    }
  }

  drawCallout(
    title: string,
    body: string,
    tone: 'warning' | 'tip' | 'danger' | 'success' = 'warning',
  ) {
    const palette = {
      warning: { bg: COLORS.amberBg, border: COLORS.amberBorder, title: '#B45309' },
      tip: { bg: COLORS.blueBg, border: COLORS.blueBorder, title: '#0369A1' },
      danger: { bg: COLORS.roseBg, border: COLORS.roseBorder, title: '#BE123C' },
      success: { bg: COLORS.emeraldBg, border: COLORS.emeraldBorder, title: '#047857' },
    }[tone];

    const textW = CONTENT_W - 28;
    this.doc.font('ZHB').fontSize(10);
    const titleH = this.doc.heightOfString(title, { width: textW, lineGap: 3 });
    this.doc.font('ZH').fontSize(9.5);
    const bodyH = this.doc.heightOfString(body, { width: textW, lineGap: 4 });
    const boxH = titleH + bodyH + 24;

    const startY = this.y;
    this.doc.roundedRect(MARGIN, startY, CONTENT_W, boxH, 7).fill(palette.bg);
    this.doc
      .roundedRect(MARGIN, startY, CONTENT_W, boxH, 7)
      .lineWidth(1)
      .strokeColor(palette.border)
      .stroke();
    this.doc.rect(MARGIN, startY + 4, 4, boxH - 8).fill(palette.border);

    this.doc
      .font('ZHB')
      .fontSize(10)
      .fillColor(palette.title)
      .text(title, MARGIN + 16, startY + 10, { width: textW, lineGap: 3 });

    this.doc
      .font('ZH')
      .fontSize(9.5)
      .fillColor(COLORS.slate700)
      .text(body, MARGIN + 16, startY + 14 + titleH, { width: textW, lineGap: 4 });

    this.y = startY + boxH + 12;
  }

  drawCodeBox(label: string, code: string) {
    const textW = CONTENT_W - 24;
    this.doc.font('MONO').fontSize(9.5);
    const codeH = this.doc.heightOfString(code, { width: textW, lineGap: 3 });
    const boxH = codeH + 34;
    const startY = this.y;

    this.doc.roundedRect(MARGIN, startY, CONTENT_W, boxH, 6).fill(COLORS.navy);
    this.doc
      .font('ZH')
      .fontSize(8.2)
      .fillColor('#94A3B8')
      .text(label, MARGIN + 12, startY + 8, { width: textW });

    this.doc
      .font('MONO')
      .fontSize(9.5)
      .fillColor('#FBBF24')
      .text(code, MARGIN + 12, startY + 23, { width: textW, lineGap: 3 });

    this.y = startY + boxH + 10;
  }

  build() {
    // =========================================================================
    // PAGE 1: COVER & 5-MINUTE OVERVIEW
    // =========================================================================
    this.addPage();

    // Hero banner
    this.doc.rect(0, 0, PAGE_W, 250).fill(COLORS.navy);
    this.doc.rect(0, 250, PAGE_W, 5).fill(COLORS.amber);

    if (fs.existsSync(LOGO_PATH)) {
      this.doc.roundedRect(MARGIN, 42, 62, 62, 12).fill('#1E293B');
      this.doc.image(LOGO_PATH, MARGIN + 7, 49, { width: 48, height: 48 });
    }

    this.doc
      .font('ZHB')
      .fontSize(10.5)
      .fillColor('#FBBF24')
      .text('STAGEX HUD · WINDOWS 桌面版安装与直播上手指南', MARGIN + 76, 48, {
        width: CONTENT_W - 76,
      });

    this.doc
      .font('ZHB')
      .fontSize(26)
      .fillColor(COLORS.white)
      .text('CS2 职业赛事直播 HUD\n零基础 5 分钟保姆级教程', MARGIN + 76, 68, {
        width: CONTENT_W - 76,
        lineGap: 5,
      });

    this.doc
      .font('ZH')
      .fontSize(10.5)
      .fillColor('#CBD5E1')
      .text(
        '专为电脑小白编写！你不需要懂编程、不需要装 Node.js，只要收到朋友发给你的安装包（StageX-HUD-Setup-Open-Beta.exe），跟着下面 6 个步骤一步步点鼠标，5 分钟就能在 OBS 里跑出职业比赛级别的透明直播画面！',
        MARGIN,
        158,
        { width: CONTENT_W, lineGap: 5 },
      );

    this.y = 276;

    // Checklist card: Before you start
    this.doc
      .font('ZHB')
      .fontSize(13)
      .fillColor(COLORS.navy)
      .text('开始前只需确认这 3 样东西', MARGIN, this.y);
    this.y += 22;

    const prereqs = [
      {
        num: '1',
        color: COLORS.amber,
        title: 'StageX 安装包',
        desc: '朋友发给你的 StageX-HUD-Setup-Open-Beta.exe（如果发的是压缩包，请先右键“全部解压缩”再双击）。',
      },
      {
        num: '2',
        color: COLORS.blue,
        title: 'Steam 与 CS2',
        desc: '电脑上已经装好 Steam 和 Counter-Strike 2（能够正常打开游戏或播放比赛 Demo 录像）。',
      },
      {
        num: '3',
        color: COLORS.emerald,
        title: 'OBS Studio',
        desc: '免费的直播/录屏软件（官网 obsproject.com 免费下载，用于把 CS2 画面和透明 HUD 叠在一起）。',
      },
    ];

    const cardW = (CONTENT_W - 20) / 3;
    const cardH = 114;
    const cardY = this.y;
    prereqs.forEach((item, idx) => {
      const x = MARGIN + idx * (cardW + 10);
      this.doc.roundedRect(x, cardY, cardW, cardH, 8).fill(COLORS.slate50);
      this.doc
        .roundedRect(x, cardY, cardW, cardH, 8)
        .lineWidth(1)
        .strokeColor(COLORS.slate200)
        .stroke();
      this.doc.circle(x + 20, cardY + 22, 11).fill(item.color);
      this.doc
        .font('ZHB')
        .fontSize(10.5)
        .fillColor(COLORS.white)
        .text(item.num, x + 9, cardY + 16, { width: 22, align: 'center' });
      this.doc
        .font('ZHB')
        .fontSize(10.5)
        .fillColor(COLORS.navy)
        .text(item.title, x + 38, cardY + 15, { width: cardW - 48 });
      this.doc
        .font('ZH')
        .fontSize(8.8)
        .fillColor(COLORS.slate700)
        .text(item.desc, x + 12, cardY + 42, { width: cardW - 24, lineGap: 3.5 });
    });
    this.y = cardY + cardH + 24;

    // 6-step visual roadmap
    this.doc
      .font('ZHB')
      .fontSize(13)
      .fillColor(COLORS.navy)
      .text('全流程 6 步总览（照着顺序做绝对不会错）', MARGIN, this.y);
    this.y += 22;

    const roadmap = [
      ['第 1 步', '安装并完成向导', '双击安装包启动；首次安装会自动弹出 3 步中文欢迎向导。'],
      ['第 2 步', '切换中文 & 保存', '向导里直接选中文，或在左侧栏 / Settings 改完点「Save Settings」。'],
      ['第 3 步', '自动扫 Steam 装插件', '一键扫描 Steam 目录写入 GSI 插件，装完务必重启一次 CS2。'],
      ['第 4 步', 'OBS 加透明画面', '添加“浏览器”源，填 1920x1080 并拖到来源列表最顶层。'],
      ['第 5 步', '进比赛藏原生 UI', '按 ~ 键打开控制台输入 1 句指令，藏掉游戏原本的重叠血条。'],
      ['第 6 步', '赛程开赛 & 急救箱', '在「赛程」建比赛切到 HUD，遇到黑屏/没数据时看最后一页。'],
    ];

    roadmap.forEach(([step, heading, desc], idx) => {
      const rowY = this.y;
      const isAlt = idx % 2 === 0;
      this.doc
        .roundedRect(MARGIN, rowY, CONTENT_W, 38, 6)
        .fill(isAlt ? COLORS.slate50 : COLORS.white);
      this.doc
        .roundedRect(MARGIN, rowY, CONTENT_W, 38, 6)
        .lineWidth(0.75)
        .strokeColor(COLORS.slate200)
        .stroke();

      this.doc.roundedRect(MARGIN + 10, rowY + 9, 46, 20, 4).fill(COLORS.navy);
      this.doc
        .font('ZHB')
        .fontSize(8.8)
        .fillColor('#FBBF24')
        .text(step, MARGIN + 10, rowY + 13, { width: 46, align: 'center' });

      this.doc
        .font('ZHB')
        .fontSize(10)
        .fillColor(COLORS.navy)
        .text(heading, MARGIN + 66, rowY + 12, { width: 105 });

      this.doc
        .font('ZH')
        .fontSize(9.2)
        .fillColor(COLORS.slate700)
        .text(desc, MARGIN + 174, rowY + 12, { width: CONTENT_W - 184 });

      this.y = rowY + 44;
    });

    // =========================================================================
    // PAGE 2: STEP 1 (INSTALL) & STEP 2 (CHINESE LANGUAGE)
    // =========================================================================
    this.addPage('第 1 步 安装软件 & 第 2 步 切换中文');

    this.drawStepHeader(
      '1',
      '双击安装 StageX-HUD-Setup-Open-Beta.exe',
      '全程点鼠标下一步即可，装完桌面会自动生成快捷方式',
      COLORS.amber,
    );

    this.drawBullets([
      {
        lead: '1. 找到安装包：',
        body: '把朋友发给你的 StageX-HUD-Setup-Open-Beta.exe 保存到桌面或下载文件夹，鼠标左键双击打开。',
      },
      {
        lead: '2. 跳过蓝屏保护提示：',
        body: '如果 Windows 弹出“Windows 已保护你的电脑”，请看下方红色防呆提醒，两下就能放行。',
      },
      {
        lead: '3. 一路点“下一步”完成安装：',
        body: '中文系统会自动显示中文安装向导。建议保持默认安装位置，依次点击「下一步」→「安装」→「完成」。',
      },
      {
        lead: '4. 首次安装欢迎向导（仅第一次启动弹出）：',
        body: '全新安装后第一次打开 StageX，会自动弹出 3 步「欢迎设置向导」——依次选择中文与游戏版本、一键扫描 Steam 安装 GSI 插件、复制 OBS 网址。完成后以后启动不再打扰！需要重开可随时点左侧栏底部的绿色★图标。',
      },
    ]);

    this.drawCallout(
      '【小白必看】弹出蓝色窗口“Windows 已保护你的电脑”怎么办？',
      '完全正常！这不是病毒！因为这是朋友自己打包的专用软件，没有花几千块向微软买商业证书，Windows 就会默认弹拦截。\n正确操作：① 点击弹窗文字中间的「更多信息 (More info)」 → ② 弹窗底部会出现新按钮，点击「仍要运行 (Run anyway)」即可正常安装！',
      'danger',
    );

    this.drawCallout(
      '【重要习惯】直播或录屏的时候，不要关闭 StageX 窗口！',
      'StageX 桌面程序相当于“发动机”，它必须一直开着，OBS 里的 HUD 画面才会实时动起来。嫌占屏幕的话点右上角「—」最小化到任务栏就行，千万别点「×」关掉！',
      'warning',
    );

    this.y += 4;

    this.drawStepHeader(
      '2',
      '切换全中文界面 & 记得点「保存设置」',
      '在欢迎向导里可直接选中文；之后也可随时在左侧边栏或 Settings 调整',
      COLORS.blue,
    );

    this.drawBullets(
      [
        {
          lead: '1. 快速切换语言（两种方式）：',
          body: '方法一：直接点左侧边栏里的语言切换按钮，立刻改「管理器语言」或「HUD 语言」；方法二：点左侧栏最底部的「Settings（设置）」图标 →「General（通用）」。',
        },
        {
          lead: '2. 两项语言分别控制哪里：',
          body: '「Manager Language（管理器语言）」改后台按钮；「HUD Language（HUD 语言）」改直播画面里的“暂停中 / 炸弹已安放 / 地图BP”等文字。两项都选「中文 (简体)」即可。',
        },
        {
          lead: '3. 修改设置后记得点「Save Settings（保存设置）」：',
          body: '在 Settings 里修改选项后，点击底部「Save Settings」才会真正生效；如果没保存就切换其他页面，会弹出“是否保存更改？”提示，防止误丢设置。',
        },
      ],
      COLORS.blue,
    );

    // =========================================================================
    // PAGE 3: STEP 3 (CS2 GSI INSTALL)
    // =========================================================================
    this.addPage('第 3 步 一键安装 CS2 游戏数据插件（GSI）');

    this.drawStepHeader(
      '3',
      '一键安装 CS2 游戏数据插件（GSI 配置）',
      '让 CS2 把比赛中的比分、血量、枪械、金钱实时发给 StageX',
      COLORS.emerald,
    );

    this.drawParagraph(
      '什么是 GSI？简单说就是一个只有 30 行文字的小配置文件（gamestate_integration_stagex.cfg）。把它放进 CS2 的配置文件夹里，CS2 才会把比赛数据传给 StageX，这是游戏官方自带的安全接口，绝对不会封号（VAC 安全）！',
    );

    // Method A box
    const methodAY = this.y;
    this.doc.roundedRect(MARGIN, methodAY, CONTENT_W, 146, 8).fill(COLORS.emeraldBg);
    this.doc
      .roundedRect(MARGIN, methodAY, CONTENT_W, 146, 8)
      .lineWidth(1.2)
      .strokeColor(COLORS.emeraldBorder)
      .stroke();

    this.doc
      .font('ZHB')
      .fontSize(11.5)
      .fillColor('#047857')
      .text('方法 A：Steam 自动检测一键安装（强烈推荐，零难度！）', MARGIN + 14, methodAY + 12);

    this.doc
      .font('ZH')
      .fontSize(9.6)
      .fillColor(COLORS.slate700)
      .text(
        '1. 推荐入口：首次启动的「欢迎设置向导」第 2 步自带 Steam 自动扫描；之后也可以随时点击左侧栏底部\n' +
          '   的绿色★图标（向导按钮），或顶部菜单「StageX → Install CS2 GSI Config」再次打开。\n' +
          '2. 向导会自动读取 Steam 的 libraryfolders.vdf，找出你所有硬盘里的 CS2（及 CS:GO Legacy）目录。\n' +
          '3. 点击对应游戏旁边的「Install」按钮即可自动写入插件；如果游戏放在自定义路径，直接粘贴文件夹路径\n' +
          '   点「Install Here」，软件会校验路径安全后自动写入 cfg 目录！',
        MARGIN + 14,
        methodAY + 34,
        { width: CONTENT_W - 28, lineGap: 4.5 },
      );

    this.y = methodAY + 158;

    // Method B
    this.doc
      .font('ZHB')
      .fontSize(11)
      .fillColor(COLORS.navy)
      .text('方法 B：手动复制粘贴（如果一键安装没找到，用这个保底）', MARGIN, this.y);
    this.y += 18;

    this.drawBullets(
      [
        {
          lead: '1. 下载配置文件：',
          body: '点击左侧栏底部的「？」设置指南（Setup Guide）按钮（或欢迎向导第 2 步右下角）→ 点击「下载 CS2 配置」，会下载名为 gamestate_integration_stagex.cfg 的文件。',
        },
        {
          lead: '2. 找到 CS2 文件夹：',
          body: '打开 Steam → 右键左侧的「Counter-Strike 2」→ 管理 → 浏览本地文件。',
        },
        {
          lead: '3. 依次双击打开子目录：',
          body: '进入 game → csgo → cfg 文件夹，把刚才下载的文件直接拖进去即可。',
        },
      ],
      COLORS.slate500,
    );

    this.drawCodeBox(
      'CS2 配置文件最终正确存放路径（确认文件就在这个 cfg 文件夹里）：',
      '...\\Steam\\steamapps\\common\\Counter-Strike Global Offensive\\game\\csgo\\cfg\\gamestate_integration_stagex.cfg',
    );

    this.drawCallout(
      '【极易踩坑！】装完 GSI 插件后，必须重启一次 CS2！',
      'CS2 只会在启动游戏的那一刻读取 cfg 里的插件。如果你装插件的时候 CS2 正开着，HUD 是收不到数据的！请完全退出 CS2 再重新进游戏，马上就会生效。',
      'danger',
    );

    // =========================================================================
    // PAGE 4: STEP 4 (OBS STUDIO SETUP WITH VISUAL DIAGRAMS)
    // =========================================================================
    this.addPage('第 4 步 在 OBS Studio 中添加透明 HUD');

    this.drawStepHeader(
      '4',
      '在 OBS Studio 里添加透明 HUD 画面',
      '填好网址、1920x1080 尺寸，并把它放在所有图层的最上面',
      COLORS.amber,
    );

    this.drawBullets([
      {
        lead: '1. 先加好游戏画面：',
        body: '打开 OBS Studio，在「来源」面板里确保你已经添加了 CS2 的游戏采集（或显示器采集）。',
      },
      {
        lead: '2. 新建“浏览器”源：',
        body: '点「来源」列表左下角的「+」号 → 选择「浏览器（Browser）」→ 名字输入 StageX HUD → 点确定。',
      },
      {
        lead: '3. 照抄下方示意图填写 4 项参数：',
        body: '把网址、宽度 1920、高度 1080 填好，并勾选「通过 OBS 控制音频」，然后点确定。',
      },
      {
        lead: '4. 放到图层最顶层：',
        body: '在「来源」列表里用鼠标把 StageX HUD 拖到最上方（必须在 CS2 游戏画面上面，不然会被挡住！）。',
      },
    ]);

    this.drawCodeBox(
      '复制到 OBS 浏览器“URL”框里的网址（也可以在 StageX 顶部菜单点「Copy OBS HUD URL」一键复制）：',
      'http://127.0.0.1:3000/hud?obs=true',
    );

    // Visual Diagram: OBS Browser Source Dialog Mockup + Layer Stack side by side
    const diagY = this.y + 2;
    const leftW = 325;
    const rightW = CONTENT_W - leftW - 14;
    const diagH = 196;

    // Left mockup: OBS Browser Source properties
    this.doc.roundedRect(MARGIN, diagY, leftW, diagH, 8).fill('#181B24');
    this.doc
      .roundedRect(MARGIN, diagY, leftW, diagH, 8)
      .lineWidth(1)
      .strokeColor('#334155')
      .stroke();
    this.doc.roundedRect(MARGIN, diagY, leftW, 26, 8).fill('#242938');
    this.doc
      .font('ZHB')
      .fontSize(9.2)
      .fillColor(COLORS.white)
      .text('OBS “浏览器”属性照抄示意图', MARGIN + 12, diagY + 7);

    const drawField = (label: string, val: string, yPos: number, highlight = false) => {
      this.doc
        .font('ZH')
        .fontSize(8.5)
        .fillColor('#CBD5E1')
        .text(label, MARGIN + 12, yPos + 5, { width: 52 });
      this.doc
        .roundedRect(MARGIN + 68, yPos, leftW - 82, 22, 4)
        .fill('#0F172A');
      this.doc
        .roundedRect(MARGIN + 68, yPos, leftW - 82, 22, 4)
        .lineWidth(highlight ? 1.2 : 0.75)
        .strokeColor(highlight ? '#F59E0B' : '#475569')
        .stroke();
      this.doc
        .font('MONO')
        .fontSize(8.5)
        .fillColor(highlight ? '#FBBF24' : '#F8FAFC')
        .text(val, MARGIN + 75, yPos + 6, { width: leftW - 94 });
    };

    drawField('URL', 'http://127.0.0.1:3000/hud?obs=true', diagY + 38, true);
    drawField('宽度', '1920', diagY + 68, true);
    drawField('高度', '1080', diagY + 98, true);

    // Checkbox row
    this.doc.roundedRect(MARGIN + 68, diagY + 130, 14, 14, 3).fill(COLORS.emerald);
    this.doc
      .font('ZHB')
      .fontSize(9)
      .fillColor(COLORS.white)
      .text('✓', MARGIN + 71, diagY + 131);
    this.doc
      .font('ZHB')
      .fontSize(8.8)
      .fillColor('#6EE7B7')
      .text('勾选：通过 OBS 控制音频', MARGIN + 88, diagY + 131, { width: 220 });

    this.doc
      .font('ZH')
      .fontSize(8)
      .fillColor('#94A3B8')
      .text('其余设置保持默认，不要乱填自定义 CSS！', MARGIN + 68, diagY + 156, {
        width: 240,
      });

    // Right mockup: OBS Layer Stack
    const rightX = MARGIN + leftW + 14;
    this.doc.roundedRect(rightX, diagY, rightW, diagH, 8).fill(COLORS.slate50);
    this.doc
      .roundedRect(rightX, diagY, rightW, diagH, 8)
      .lineWidth(1)
      .strokeColor(COLORS.slate300)
      .stroke();

    this.doc
      .font('ZHB')
      .fontSize(9.5)
      .fillColor(COLORS.navy)
      .text('OBS“来源”图层顺序', rightX + 12, diagY + 11, { width: rightW - 24 });

    // Top layer (HUD)
    this.doc.roundedRect(rightX + 12, diagY + 38, rightW - 24, 48, 6).fill(COLORS.amberBg);
    this.doc
      .roundedRect(rightX + 12, diagY + 38, rightW - 24, 48, 6)
      .lineWidth(1.2)
      .strokeColor(COLORS.amber)
      .stroke();
    this.doc
      .font('ZHB')
      .fontSize(9.5)
      .fillColor('#B45309')
      .text('1. StageX HUD（最顶层）', rightX + 20, diagY + 46, { width: rightW - 40 });
    this.doc
      .font('ZH')
      .fontSize(8.2)
      .fillColor(COLORS.slate700)
      .text('透明覆层，必须排在最上面！', rightX + 20, diagY + 63, { width: rightW - 40 });

    // Bottom layer (CS2)
    this.doc.roundedRect(rightX + 12, diagY + 98, rightW - 24, 48, 6).fill(COLORS.blueBg);
    this.doc
      .roundedRect(rightX + 12, diagY + 98, rightW - 24, 48, 6)
      .lineWidth(1)
      .strokeColor(COLORS.blueBorder)
      .stroke();
    this.doc
      .font('ZHB')
      .fontSize(9.5)
      .fillColor('#0369A1')
      .text('2. CS2 游戏画面（下层）', rightX + 20, diagY + 106, { width: rightW - 40 });
    this.doc
      .font('ZH')
      .fontSize(8.2)
      .fillColor(COLORS.slate700)
      .text('游戏采集 / 显示器采集', rightX + 20, diagY + 123, { width: rightW - 40 });

    this.doc
      .font('ZH')
      .fontSize(8.2)
      .fillColor(COLORS.slate500)
      .text('提示：画面没对齐屏幕？选中 StageX HUD 按 Ctrl + F 一键铺满！', rightX + 12, diagY + 156, {
        width: rightW - 24,
        lineGap: 3,
      });

    this.y = diagY + diagH + 14;

    this.drawCallout(
      '为什么刚加完 OBS 里看起来“空空的”？',
      '这是正常的！HUD 背景默认是 100% 透明的，只有在你真正进入一场 CS2 比赛或开始播放 Demo 录像时，血条、比分牌和雷达才会自动浮现出来。',
      'tip',
    );

    // =========================================================================
    // PAGE 5: STEP 5 (ENTER MATCH & CONSOLE COMMANDS)
    // =========================================================================
    this.addPage('第 5 步 进入 CS2 对局并隐藏游戏自带 UI');

    this.drawStepHeader(
      '5',
      '进入比赛/观战，并隐藏 CS2 原生界面',
      '防止游戏原本的血条、比分和 StageX HUD 叠在一起变成“重影”',
      COLORS.blue,
    );

    this.drawBullets(
      [
        {
          lead: '1. 先打开 CS2 控制台开关（只需设一次）：',
          body: '进入 CS2 设置（齿轮图标）→ 游戏（Game）→ 找到「启用开发者控制台 (~)」→ 改成「是 (Yes)」。',
        },
        {
          lead: '2. 进入对局观战或播放 Demo：',
          body: '进入 GOTV 观战、比赛裁判位，或者按 Shift+F2 播放一场比赛录像（Demo）。此时回头看 OBS，StageX HUD 已经开始显示实时比分和血量了！',
        },
        {
          lead: '3. 按波浪键「~」打开控制台：',
          body: '按下键盘左上角 Esc 正下方的「~」键，弹出黑色控制台输入框。',
        },
        {
          lead: '4. 粘贴下面的指令并按回车：',
          body: '根据你想要的效果，复制下面其中一条指令按回车即可瞬间隐藏游戏原生 UI。',
        },
      ],
      COLORS.blue,
    );

    this.drawCodeBox(
      '推荐新手使用（隐藏所有原生血条比分，但保留 CS2 自带右上角击杀播报）：',
      'cl_draw_only_deathnotices 1',
    );

    this.drawCodeBox(
      '进阶用法（连原生击杀播报也完全藏掉，仅在开启 StageX 自定义击杀播报时使用）：',
      'cl_drawhud 1; cl_draw_only_deathnotices 1; cl_drawhud_force_deathnotices -1',
    );

    this.drawCodeBox(
      '想自己正常打排位 / 恢复 CS2 原本界面时，输入这句回车：',
      'cl_draw_only_deathnotices 0',
    );

    this.drawCallout(
      '【直播小技巧】怎么单独预览 HUD，不用一直切 OBS？',
      '在 StageX 顶部菜单点「StageX → Open HUD Preview (16:9)」（快捷键 Ctrl+Shift+H），就会弹出一个独立的 16:9 预览小窗，方便你随时检查队标、颜色和比分动画效果。',
      'success',
    );

    this.y += 4;

    // Quick daily operations cheatsheet
    this.doc
      .font('ZHB')
      .fontSize(13)
      .fillColor(COLORS.navy)
      .text('日常导播常用功能 30 秒速查', MARGIN, this.y);
    this.y += 20;

    const ops = [
      {
        tab: '赛程 (Fixtures)',
        desc: '新建/编辑所有比赛都在这里！选好 A/B 战队和赛制后，点「Use for HUD」即可推送到直播画面。',
      },
      {
        tab: '比赛 (Match)',
        desc: '专管当前正在直播的对局：换边、调比分、Map Veto（设 LIVE 后播放 Demo 雷达会显示 Picked by 队名）、标签与战队样式、雷达自动缩放预设（1.5x / 1.85x / 2.2x）。',
      },
      {
        tab: '主题 (Theme)',
        desc: '已精简为 4 项：HUD 颜色、透明度、窗口背景图、Logo 与赞助商（标签与战队样式已移至「比赛」页）。',
      },
      {
        tab: '导播台 (Director)',
        desc: '切换直播场景与过场动画。注意：暂停音乐（Timeout Music）仅在战术暂停期间自动播放，绝不用于其他场景！',
      },
      {
        tab: '数据文件夹',
        desc: '顶部菜单「StageX → Open Data & Uploads Folder」可一键打开数据库和队标文件夹，换电脑直接拷走即可备份。',
      },
    ];

    ops.forEach((op, idx) => {
      const yPos = this.y;
      const rowH = op.tab === '比赛 (Match)' ? 48 : 42;
      this.doc
        .roundedRect(MARGIN, yPos, CONTENT_W, rowH, 6)
        .fill(idx % 2 === 0 ? COLORS.slate50 : COLORS.white);
      this.doc
        .roundedRect(MARGIN, yPos, CONTENT_W, rowH, 6)
        .lineWidth(0.75)
        .strokeColor(COLORS.slate200)
        .stroke();

      this.doc
        .font('ZHB')
        .fontSize(9.2)
        .fillColor(COLORS.amber)
        .text(op.tab, MARGIN + 12, yPos + (rowH - 12) / 2, { width: 96 });

      this.doc
        .font('ZH')
        .fontSize(8.7)
        .fillColor(COLORS.slate700)
        .text(op.desc, MARGIN + 112, yPos + 6, { width: CONTENT_W - 122, lineGap: 2.8 });

      this.y = yPos + rowH + 5;
    });

    // =========================================================================
    // PAGE 6: BEGINNER FAQ & TROUBLESHOOTING
    // =========================================================================
    this.addPage('第 6 步 小白翻车急救箱（常见问题排查）');

    this.drawStepHeader(
      '6',
      '小白翻车急救箱（99% 的问题都在这里！）',
      '遇到画面不显示、没数据、没声音别慌，先对照下面 6 条逐一排查',
      COLORS.rose,
    );

    const faqs = [
      {
        q: 'Q1：OBS 里完全看不到任何 HUD，或者一直是空白？',
        a: '① 先检查 StageX 桌面软件是不是开着（千万别关掉它）；② 在 OBS 里右键「StageX HUD」浏览器源 → 点击「刷新当前页面缓存」；③ 确认 StageX HUD 在「来源」列表的最顶部，没有被游戏画面盖住。',
      },
      {
        q: 'Q2：OBS 里能看到 HUD 外框，但比分、血量、玩家全都是空的？',
        a: '① 游戏在大厅主菜单时本来就没有比赛数据，必须进入真实对局、观战或播放 Demo 才会显示；② 如果进游戏了还是没数据，说明第 3 步的 GSI 插件没生效：请重新点一次「Install CS2 GSI Config」，然后【彻底关闭并重启 CS2】！',
      },
      {
        q: 'Q3：HUD 背景不是透明的，挡住了后面的 CS2 游戏画面？',
        a: '检查 OBS 浏览器源里的 URL：末尾必须带上 ?obs=true（完整地址为 http://127.0.0.1:3000/hud?obs=true），并且不要修改 OBS 默认的“自定义 CSS”栏。',
      },
      {
        q: 'Q4：直播间里有回音 / 重音，或者听不到过场和暂停音乐？',
        a: '在 OBS 浏览器源属性里务必勾选「通过 OBS 控制音频」，之后在 OBS 下方“混音器”里调音量。同时不要用 Chrome/Edge 浏览器重复打开多个 /hud 页面，否则浏览器和 OBS 会同时放声音导致回音。',
      },
      {
        q: 'Q5：播放 Demo 比赛录像时，雷达左上角只显示“Playing on Inferno”没显示 Picked by 队名？',
        a: '先去左侧栏「比赛 (Match) → Map Veto 编辑器」把对应地图状态点成 LIVE（并确认当前对局已在「赛程」里点过 Use for HUD）。现在即便 Demo 地图带 workshop/ 前缀也能正确显示 “Picked by 队名”！',
      },
      {
        q: 'Q6：电脑上 3000 端口被占用，或想重新打开欢迎安装向导怎么办？',
        a: 'StageX 会自动切换到 3001、3002 等空闲端口；点「StageX → Copy OBS HUD URL」复制新地址，再点左侧栏底部绿色★图标打开向导一键更新 GSI 端口即可！本软件仅本地运行，不会窃取账号信息。',
      },
    ];

    faqs.forEach((item) => {
      const textW = CONTENT_W - 26;
      this.doc.font('ZHB').fontSize(10);
      const qH = this.doc.heightOfString(item.q, { width: textW, lineGap: 3 });
      this.doc.font('ZH').fontSize(9.2);
      const aH = this.doc.heightOfString(item.a, { width: textW, lineGap: 4 });
      const boxH = qH + aH + 24;

      const startY = this.y;
      this.doc.roundedRect(MARGIN, startY, CONTENT_W, boxH, 7).fill(COLORS.slate50);
      this.doc
        .roundedRect(MARGIN, startY, CONTENT_W, boxH, 7)
        .lineWidth(0.9)
        .strokeColor(COLORS.slate200)
        .stroke();

      this.doc
        .font('ZHB')
        .fontSize(10)
        .fillColor(COLORS.navy)
        .text(item.q, MARGIN + 13, startY + 10, { width: textW, lineGap: 3 });

      this.doc
        .font('ZH')
        .fontSize(9.2)
        .fillColor(COLORS.slate700)
        .text(item.a, MARGIN + 13, startY + 15 + qH, { width: textW, lineGap: 4 });

      this.y = startY + boxH + 10;
    });

    // Final friendly banner
    const finalY = this.y + 4;
    this.doc.roundedRect(MARGIN, finalY, CONTENT_W, 64, 8).fill(COLORS.navy);
    this.doc
      .font('ZHB')
      .fontSize(11.5)
      .fillColor('#FBBF24')
      .text('祝你直播 / 观战顺利！GGWP！', MARGIN + 16, finalY + 14);
    this.doc
      .font('ZH')
      .fontSize(9.2)
      .fillColor('#CBD5E1')
      .text(
        '以后随时可以在 StageX 软件顶部菜单「StageX → Open Setup Guide (中文新手教程 PDF)」重新打开本说明书。如果还是卡在某一步，把报错截图发给给你发安装包的朋友即可！',
        MARGIN + 16,
        finalY + 32,
        { width: CONTENT_W - 32, lineGap: 3.5 },
      );
  }
}

async function main() {
  fs.mkdirSync(OUTPUT_DIR, { recursive: true });
  const fonts = resolveFonts();
  console.log('[StageX PDF] Using fonts:', fonts);

  const builder = new GuideBuilder(fonts);
  const stream = fs.createWriteStream(OUTPUT_PDF);

  const done = new Promise<void>((resolve, reject) => {
    stream.on('finish', resolve);
    stream.on('error', reject);
  });

  builder.doc.pipe(stream);
  builder.build();
  builder.doc.end();

  await done;

  const stats = fs.statSync(OUTPUT_PDF);
  console.log(
    `[StageX PDF] Generated ${OUTPUT_PDF} (${(stats.size / 1024).toFixed(1)} KB, ${builder.pageNum} pages)`,
  );
}

main().catch((err) => {
  console.error('[StageX PDF] Failed:', err);
  process.exit(1);
});
