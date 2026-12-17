import { useEffect, useRef, useState } from 'react';
import gsap from 'gsap';
import { ScrollTrigger } from 'gsap/ScrollTrigger';
import Lenis from 'lenis';
import { initHeroCanvas } from './webgl/heroCanvas';
import { initSpecsCanvas } from './webgl/specsCanvas';
import type { Racket3DController } from './webgl/racket3dModel';

gsap.registerPlugin(ScrollTrigger);

// Active Moroccan store WhatsApp number (country code 212 without +)
const WHATSAPP_PHONE = '212666330804';
const WHATSAPP_DISPLAY = '+212 666 330 804';

type FinishId = 'chalk' | 'graphite' | 'sage';
type PackLabel = 'قطعة واحدة + قاعدة' | 'عرض مضربين' | 'عرض 3 مضارب';
type ReviewCategory = 'all' | 'uv' | 'daily';

interface FormErrors {
  name?: string;
  phone?: string;
  city?: string;
  address?: string;
}

const STORAGE_KEYS = {
  theme: 'volta-shield:theme',
  bag: 'volta-shield:bag',
  customer: 'volta-shield:customer',
  order: 'volta-shield:order',
} as const;

function safeReadStorage<T>(
  key: string,
  validate: (value: unknown) => value is T
): T | null {
  try {
    const raw = window.localStorage.getItem(key);
    if (!raw) return null;
    const parsed: unknown = JSON.parse(raw);
    return validate(parsed) ? parsed : null;
  } catch {
    return null;
  }
}

function safeWriteStorage(key: string, value: unknown) {
  try {
    if (value === null || value === undefined) {
      window.localStorage.removeItem(key);
    } else {
      window.localStorage.setItem(key, JSON.stringify(value));
    }
  } catch {
    // Ignore storage failures (private mode / quota)
  }
}

function isBagItem(value: unknown): value is BagItem {
  if (!value || typeof value !== 'object') return false;
  const item = value as Record<string, unknown>;
  return (
    (item.finish === 'chalk' ||
      item.finish === 'graphite' ||
      item.finish === 'sage') &&
    (item.pack === 'قطعة واحدة + قاعدة' ||
      item.pack === 'عرض مضربين' ||
      item.pack === 'عرض 3 مضارب') &&
    typeof item.price === 'number' &&
    Number.isFinite(item.price) &&
    item.price > 0 &&
    typeof item.qty === 'number' &&
    Number.isInteger(item.qty) &&
    item.qty > 0 &&
    item.qty <= 20
  );
}

function isBag(value: unknown): value is BagItem[] {
  return Array.isArray(value) && value.length <= 20 && value.every(isBagItem);
}

interface CustomerDraft {
  name: string;
  phone: string;
  city: string;
  address: string;
}

function isCustomerDraft(value: unknown): value is CustomerDraft {
  if (!value || typeof value !== 'object') return false;
  const draft = value as Record<string, unknown>;
  return (
    typeof draft.name === 'string' &&
    typeof draft.phone === 'string' &&
    typeof draft.city === 'string' &&
    typeof draft.address === 'string'
  );
}

interface CustomerReview {
  id: string;
  name: string;
  city: string;
  pack: PackLabel;
  category: Exclude<ReviewCategory, 'all'>;
  rating: string;
  quote: string;
}

interface BagItem {
  finish: FinishId;
  pack: PackLabel;
  price: number;
  qty: number;
}

interface PreparedOrder {
  items: BagItem[];
  total: number;
  name: string;
  phone: string;
  city: string;
  address: string;
  whatsappUrl: string;
  status: 'ready' | 'opened';
}

function isPreparedOrder(value: unknown): value is PreparedOrder {
  if (!value || typeof value !== 'object') return false;
  const order = value as Record<string, unknown>;
  return (
    isBag(order.items) &&
    order.items.length > 0 &&
    typeof order.total === 'number' &&
    typeof order.name === 'string' &&
    typeof order.phone === 'string' &&
    typeof order.city === 'string' &&
    typeof order.address === 'string' &&
    typeof order.whatsappUrl === 'string' &&
    order.whatsappUrl.startsWith('https://wa.me/') &&
    (order.status === 'ready' || order.status === 'opened')
  );
}

const FINISH_STUDIO_ASSETS: Record<
  FinishId,
  { src: string; bounds: { cx: number; cy: number; rx: number; ry: number } }
> = {
  chalk: {
    src: '/assets/images/chalk-cutout.webp',
    bounds: { cx: 0.498, cy: 0.287, rx: 0.148, ry: 0.164 },
  },
  graphite: {
    src: '/assets/images/graphite-cutout.webp',
    bounds: { cx: 0.5, cy: 0.272, rx: 0.162, ry: 0.174 },
  },
  sage: {
    src: '/assets/images/sage-cutout.webp',
    bounds: { cx: 0.5, cy: 0.27, rx: 0.162, ry: 0.174 },
  },
};

const SCENE_WIDTH = 1376;
const SCENE_HEIGHT = 768;

function sceneImage(filename: string, width = 1376) {
  return {
    src: `/assets/images/${filename}-${width}.webp`,
    srcSet: `/assets/images/${filename}-900.webp 900w, /assets/images/${filename}-${width}.webp ${width}w`,
  };
}

const FINISH_META: Record<FinishId, { name: string; dot: string }> = {
  chalk: { name: 'أبيض مطفي', dot: '#ECEEF2' },
  graphite: { name: 'رمادي داكن', dot: '#2A2F3D' },
  sage: { name: 'أخضر معدني', dot: '#6A836E' },
};

const HERO_FINISHES: FinishId[] = ['chalk', 'graphite', 'sage'];

const PACK_OPTIONS: {
  pack: PackLabel;
  price: number;
  scale: number;
  unitPrice: number;
  savings?: number;
  badge?: string;
}[] = [
  {
    pack: 'قطعة واحدة + قاعدة',
    price: 199,
    scale: 0.94,
    unitPrice: 199,
  },
  {
    pack: 'عرض مضربين',
    price: 349,
    scale: 1.0,
    unitPrice: Math.round(349 / 2),
    savings: 199 * 2 - 349,
    badge: 'الأكثر طلباً',
  },
  {
    pack: 'عرض 3 مضارب',
    price: 499,
    scale: 1.06,
    unitPrice: Math.round(499 / 3),
    savings: 199 * 3 - 499,
  },
];

const MOROCCO_CITIES = [
  'الدار البيضاء',
  'الرباط',
  'سلا',
  'مراكش',
  'طنجة',
  'فاس',
  'أكادير',
  'مكناس',
  'وجدة',
  'تطوان',
  'القنيطرة',
  'المحمدية',
  'الجديدة',
  'بني ملال',
  'الناظور',
  'مدينة أخرى',
];

const SHOWCASE_STAGES = [
  {
    ...sceneImage('showcase-terrace'),
    alt: 'مضرب فولتا شيلد مع قاعدة الشحن على طاولة حجرية في تراس رياضي مغربي مشمس',
    title: 'أناقة مغربية وحماية ذكية',
    sub: 'تصميم عصري ينسجم مع التراس، الصالون وغرفة النوم',
  },
  {
    ...sceneImage('showcase-mesh'),
    alt: 'صورة ماكرو للشبكة المعدنية ثلاثية الطبقات مع شرارة كهربائية بقوة 3000 فولت',
    title: 'صعق فوري 3000 فولت',
    sub: 'شبكة معدنية عالية الكثافة تقضي على البعوض فور التلامس',
  },
  {
    ...sceneImage('showcase-dock'),
    alt: 'مضرب فولتا شيلد مثبت عمودياً في قاعدة شحن USB على مكتب داكن',
    title: 'قاعدة شحن USB ذكية',
    sub: 'بطارية ليثيوم 1200 مللي أمبير تشحن بسهولة وتدوم طويلاً',
  },
  {
    ...sceneImage('showcase-uv-night'),
    alt: 'مضرب فولتا شيلد يضيء بالأشعة فوق البنفسجية ليلاً على طاولة السرير',
    title: 'مصيدة ليلية بالأشعة UV',
    sub: 'إضاءة بنفسجية تجذب البعوض وتقضي عليه بصمت تام أثناء نومك',
  },
];

const MOROCCAN_REVIEWS: CustomerReview[] = [
  {
    id: 'rev-1',
    name: 'يوسف العلمي',
    city: 'الدار البيضاء',
    pack: 'عرض مضربين',
    category: 'uv',
    rating: '5.0',
    quote:
      'صراحة نفعنا بزاف هاد الصيف، بالليل كنخليه فوق القاعدة ديالو في بيت النعاس بالضوء البنفسجي وكيجبد الناموس بوحدو بلا مبيدات وبلا صداع. التوصيل وصلني لغد ليه.',
  },
  {
    id: 'rev-2',
    name: 'سلمى بنجلون',
    city: 'الرباط',
    pack: 'قطعة واحدة + قاعدة',
    category: 'daily',
    rating: '5.0',
    quote:
      'الجودة ديال البلاستيك والشبكة ممتازة ومقارنة مع المضارب العادية اللي كتخسر دغيا هادا صحيح وخفيف فـ اليد. أمان الأطفال في الطبقة الخارجية عاطي راحة البال.',
  },
  {
    id: 'rev-3',
    name: 'أمين التازي',
    city: 'مراكش',
    pack: 'عرض 3 مضارب',
    category: 'daily',
    rating: '4.9',
    quote:
      'فـ مراكش مع السخونية كيكون الناموس كثير، خديت عرض 3 مضارب للدار والجردة. البطارية كتدوم أيام وشحن USB ساهل بزاف، والدفع عند الاستلام كان مضبوط.',
  },
  {
    id: 'rev-4',
    name: 'خديجة بوعبيد',
    city: 'طنجة',
    pack: 'عرض مضربين',
    category: 'uv',
    rating: '5.0',
    quote:
      'الضوء البنفسجي خفيف وما كيبرزطش فـ النعاس، والصباح كنلقى الشبكة قضات على البعوض كامل. الخدمة عبر واتساب كانت سريعة والسيد ديال التوصيل تعامل مزيان.',
  },
  {
    id: 'rev-5',
    name: 'مراد الإدريسي',
    city: 'أكادير',
    pack: 'قطعة واحدة + قاعدة',
    category: 'daily',
    rating: '4.8',
    quote:
      'القوة ديال 3000 فولت فورية من أول ضربة حتى للذباب الصغير. اللي عجبني أكثر هو أنه كيتحط واقف فوق المكتب بشكل أنيق وما كياخدش مساحة.',
  },
  {
    id: 'rev-6',
    name: 'نادية الفاسي',
    city: 'فاس',
    pack: 'عرض مضربين',
    category: 'uv',
    rating: '5.0',
    quote:
      'ما بقيناش كنستعملو البخاخات الكيماوية في غرف الدراري. مضرب بالنهار ومصيدة ليلية بالليل، عملي جداً وثمن مناسب مقارنة بالجودة ديالو.',
  },
];

function buildWhatsAppUrl(
  items: BagItem[],
  total: number,
  customer?: {
    name?: string;
    phone?: string;
    city?: string;
    address?: string;
  }
): string {
  const lines: string[] = [
    'السلام عليكم، أريد طلب مضرب الناموس الكهربائي فولتا شيلد (الدفع عند الاستلام):',
  ];

  lines.push('');
  items.forEach((item, index) => {
    lines.push(
      `${index + 1}. ${item.pack} (${FINISH_META[item.finish].name}) × ${item.qty} — ${item.price * item.qty} درهم`
    );
  });

  lines.push('');
  lines.push(`المجموع: ${total} درهم`);
  lines.push('التوصيل: مجاني لجميع مدن المغرب');
  lines.push('طريقة الدفع: الدفع عند الاستلام');

  if (customer?.name || customer?.phone || customer?.city || customer?.address) {
    lines.push('');
    lines.push('معلومات التوصيل:');
    if (customer.name) lines.push(`الاسم: ${customer.name}`);
    if (customer.phone) lines.push(`الهاتف: ${customer.phone}`);
    if (customer.city) lines.push(`المدينة: ${customer.city}`);
    if (customer.address) lines.push(`العنوان: ${customer.address}`);
  }

  return `https://wa.me/${WHATSAPP_PHONE}?text=${encodeURIComponent(lines.join('\n'))}`;
}

function buildInquiryUrl(): string {
  const text =
    'السلام عليكم، بغيت معلومات على مضرب الناموس الكهربائي فولتا شيلد 2 في 1 (الدفع عند الاستلام).';
  return `https://wa.me/${WHATSAPP_PHONE}?text=${encodeURIComponent(text)}`;
}

export default function App() {
  const [theme, setTheme] = useState<'dark' | 'light'>(() => {
    const saved = safeReadStorage<'dark' | 'light'>(
      STORAGE_KEYS.theme,
      (value): value is 'dark' | 'light' =>
        value === 'dark' || value === 'light'
    );
    if (saved) return saved;
    return window.matchMedia('(prefers-color-scheme: dark)').matches
      ? 'dark'
      : 'light';
  });
  const [finish, setFinish] = useState<FinishId>('chalk');
  const [pack, setPack] = useState<PackLabel>('قطعة واحدة + قاعدة');
  const [price, setPrice] = useState<number>(199);
  const [activeStage, setActiveStage] = useState<number>(0);
  const [captionBlur, setCaptionBlur] = useState<boolean>(false);
  const [splitPct, setSplitPct] = useState<number>(50);
  const [splitAnimate, setSplitAnimate] = useState<boolean>(false);
  const [bag, setBag] = useState<BagItem[]>(
    () => safeReadStorage(STORAGE_KEYS.bag, isBag) ?? []
  );
  const [drawerOpen, setDrawerOpen] = useState<boolean>(false);
  const [reviewFilter, setReviewFilter] = useState<ReviewCategory>('all');
  const [orderViewMode, setOrderViewMode] = useState<'3d' | 'studio'>('3d');
  const [order3dInView, setOrder3dInView] = useState<boolean>(false);
  const [modelUvMode, setModelUvMode] = useState<boolean>(true);
  const [modelExploded, setModelExploded] = useState<boolean>(false);
  const [heroUvHover, setHeroUvHover] = useState<boolean>(false);
  const [justAdded, setJustAdded] = useState<boolean>(false);
  const [liveMessage, setLiveMessage] = useState<string>('');

  // COD Customer Form State
  const initialCustomer =
    safeReadStorage(STORAGE_KEYS.customer, isCustomerDraft) ?? null;
  const [customerName, setCustomerName] = useState<string>(
    initialCustomer?.name ?? ''
  );
  const [customerPhone, setCustomerPhone] = useState<string>(
    initialCustomer?.phone ?? ''
  );
  const [customerCity, setCustomerCity] = useState<string>(
    initialCustomer?.city ?? ''
  );
  const [customerAddress, setCustomerAddress] = useState<string>(
    initialCustomer?.address ?? ''
  );
  const [formErrors, setFormErrors] = useState<FormErrors>({});
  const [preparedOrder, setPreparedOrder] = useState<PreparedOrder | null>(
    () => safeReadStorage(STORAGE_KEYS.order, isPreparedOrder)
  );

  const activeBounds = FINISH_STUDIO_ASSETS[finish].bounds;
  const cutoutSrc = FINISH_STUDIO_ASSETS[finish].src;

  const heroCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const specsCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const orderStageShellRef = useRef<HTMLDivElement | null>(null);
  const order3dMountRef = useRef<HTMLDivElement | null>(null);
  const racket3dCtrlRef = useRef<Racket3DController | null>(null);
  const modelStateRef = useRef({ finish, uvMode: modelUvMode, exploded: modelExploded, theme });
  modelStateRef.current = { finish, uvMode: modelUvMode, exploded: modelExploded, theme };
  const heroStageRef = useRef<HTMLDivElement | null>(null);
  const tiltWrapRef = useRef<HTMLDivElement | null>(null);
  const shadowRef = useRef<HTMLDivElement | null>(null);
  const showcaseRef = useRef<HTMLElement | null>(null);
  const frameRefs = useRef<(HTMLElement | null)[]>([]);
  const bentoGridRef = useRef<HTMLDivElement | null>(null);
  const compWrapRef = useRef<HTMLDivElement | null>(null);
  const drawerRef = useRef<HTMLElement | null>(null);
  const drawerCloseRef = useRef<HTMLButtonElement | null>(null);
  const bagTriggerRef = useRef<HTMLButtonElement | null>(null);
  const receiptHeadingRef = useRef<HTMLHeadingElement | null>(null);
  const lastFocusedRef = useRef<HTMLElement | null>(null);
  const justAddedTimerRef = useRef<number | null>(null);
  const isDraggingRef = useRef<boolean>(false);
  const stageIdxRef = useRef<number>(0);
  const stageTimerRef = useRef<number | null>(null);
  const selectedConfigRef = useRef<{
    finish: FinishId;
    pack: PackLabel;
    price: number;
  }>({ finish: 'chalk', pack: 'قطعة واحدة + قاعدة', price: 199 });

  useEffect(() => {
    document.documentElement.setAttribute('data-theme', theme);
    safeWriteStorage(STORAGE_KEYS.theme, theme);
    racket3dCtrlRef.current?.setTheme(theme);
  }, [theme]);

  useEffect(() => {
    safeWriteStorage(STORAGE_KEYS.bag, bag.length ? bag : null);
  }, [bag]);

  useEffect(() => {
    if (customerName || customerPhone || customerCity || customerAddress) {
      safeWriteStorage(STORAGE_KEYS.customer, {
        name: customerName,
        phone: customerPhone,
        city: customerCity,
        address: customerAddress,
      });
    } else {
      safeWriteStorage(STORAGE_KEYS.customer, null);
    }
  }, [customerName, customerPhone, customerCity, customerAddress]);

  useEffect(() => {
    safeWriteStorage(STORAGE_KEYS.order, preparedOrder);
  }, [preparedOrder]);

  // Lazy-load the Three.js scene only when the order stage approaches the viewport
  useEffect(() => {
    const shell = orderStageShellRef.current;
    if (!shell) return;
    if (!('IntersectionObserver' in window)) {
      setOrder3dInView(true);
      return;
    }
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) {
          setOrder3dInView(true);
          observer.disconnect();
        }
      },
      { rootMargin: '450px 0px' }
    );
    observer.observe(shell);
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    if (orderViewMode !== '3d' || !order3dInView) {
      racket3dCtrlRef.current?.dispose();
      racket3dCtrlRef.current = null;
      return;
    }

    const mount = order3dMountRef.current;
    if (!mount) return;

    let cancelled = false;
    let ctrl: Racket3DController | null = null;

    import('./webgl/racket3dModel')
      .then(({ initRacket3DModel }) => {
        if (cancelled) return;
        const latest = modelStateRef.current;
        ctrl = initRacket3DModel(mount, {
          finish: latest.finish,
          uvMode: latest.uvMode,
          exploded: latest.exploded,
          theme: latest.theme,
        });
        racket3dCtrlRef.current = ctrl;
      })
      .catch(() => {
        // 3D module failed to load: keep the studio preview usable
      });

    return () => {
      cancelled = true;
      ctrl?.dispose();
      if (racket3dCtrlRef.current === ctrl) {
        racket3dCtrlRef.current = null;
      }
    };
    // Mount once per 3d view toggle; live prop changes sync below without recreating scene
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [orderViewMode, order3dInView]);

  useEffect(() => {
    racket3dCtrlRef.current?.setFinish(finish);
  }, [finish]);

  useEffect(() => {
    racket3dCtrlRef.current?.setUvMode(modelUvMode);
  }, [modelUvMode]);

  useEffect(() => {
    racket3dCtrlRef.current?.setExploded(modelExploded);
  }, [modelExploded]);

  useEffect(() => {
    const prefersReduced = window.matchMedia(
      '(prefers-reduced-motion: reduce)'
    ).matches;

    const cleanupHeroGl = initHeroCanvas(heroCanvasRef.current);
    const cleanupSpecsGl = initSpecsCanvas(specsCanvasRef.current);

    let lenis: InstanceType<typeof Lenis> | null = null;
    let lenisTicker: ((time: number) => void) | null = null;
    if (!prefersReduced) {
      lenis = new Lenis({
        duration: 1.05,
        easing: (t: number) => Math.min(1, 1.001 - Math.pow(2, -10 * t)),
        smoothWheel: true,
      });
      lenis.on('scroll', ScrollTrigger.update);
      lenisTicker = (time: number) => {
        lenis?.raf(time * 1000);
      };
      gsap.ticker.add(lenisTicker);
      gsap.ticker.lagSmoothing(0);
    }

    let targetRotX = 0;
    let targetRotY = 0;
    let curRotX = 0;
    let curRotY = 0;
    let velX = 0;
    let velY = 0;
    let tiltTicker: (() => void) | null = null;

    const heroStage = heroStageRef.current;
    const onHeroMove = (e: PointerEvent) => {
      if (!heroStage) return;
      const rect = heroStage.getBoundingClientRect();
      const nx = ((e.clientX - rect.left) / rect.width - 0.5) * 2;
      const ny = ((e.clientY - rect.top) / rect.height - 0.5) * 2;
      targetRotY = nx * 14;
      targetRotX = -ny * 10;
    };
    const onHeroLeave = () => {
      targetRotX = 0;
      targetRotY = 0;
    };

    if (heroStage && tiltWrapRef.current && !prefersReduced) {
      heroStage.addEventListener('pointermove', onHeroMove);
      heroStage.addEventListener('pointerleave', onHeroLeave);
      tiltTicker = () => {
        const ax = (targetRotX - curRotX) * 0.08;
        const ay = (targetRotY - curRotY) * 0.08;
        velX = (velX + ax) * 0.82;
        velY = (velY + ay) * 0.82;
        curRotX += velX;
        curRotY += velY;
        if (tiltWrapRef.current) {
          tiltWrapRef.current.style.transform = `rotateX(${curRotX.toFixed(2)}deg) rotateY(${curRotY.toFixed(2)}deg)`;
        }
        if (shadowRef.current) {
          shadowRef.current.style.transform = `translateX(${(-curRotY * 1.4).toFixed(1)}px) scale(${1 - Math.abs(curRotX) * 0.01})`;
        }
      };
      gsap.ticker.add(tiltTicker);
    }

    const gsapCtx = gsap.context(() => {
      if (prefersReduced) return;

      const frames = frameRefs.current.filter(
        (el): el is HTMLElement => el !== null
      );
      if (showcaseRef.current && frames.length === 4) {
        const isMobile = window.matchMedia('(max-width: 768px)').matches;
        const tl = gsap.timeline({
          scrollTrigger: {
            trigger: showcaseRef.current,
            start: 'top top',
            end: isMobile ? '+=135%' : '+=200%',
            pin: true,
            scrub: 0.65,
            onUpdate: (self: { progress: number }) => {
              const t = self.progress * 3.5;
              let nextIdx = 0;
              if (t >= 3.07) nextIdx = 3;
              else if (t >= 2.02) nextIdx = 2;
              else if (t >= 0.97) nextIdx = 1;

              if (nextIdx !== stageIdxRef.current) {
                stageIdxRef.current = nextIdx;
                setCaptionBlur(true);
                if (stageTimerRef.current !== null) {
                  window.clearTimeout(stageTimerRef.current);
                }
                stageTimerRef.current = window.setTimeout(() => {
                  stageTimerRef.current = null;
                  setActiveStage(nextIdx);
                  setCaptionBlur(false);
                }, 100);
              }
            },
          },
        });

        const wipeStarts = [0.25, 1.3, 2.35];
        frames.forEach((frame, i) => {
          if (i === 0) return;
          tl.fromTo(
            frame,
            { clipPath: 'inset(0 0 0 100%)' },
            { clipPath: 'inset(0 0 0 0%)', ease: 'none', duration: 0.8 },
            wipeStarts[i - 1]
          );
        });
        tl.set({}, {}, 3.5);
      }

      if (bentoGridRef.current) {
        gsap.from('.reveal-tile', {
          y: 28,
          scale: 0.96,
          opacity: 0,
          duration: 0.65,
          stagger: 0.08,
          ease: 'power3.out',
          clearProps: 'transform,opacity',
          scrollTrigger: {
            trigger: bentoGridRef.current,
            start: 'top 82%',
            once: true,
          },
        });
      }
    });

    return () => {
      if (stageTimerRef.current !== null) {
        window.clearTimeout(stageTimerRef.current);
        stageTimerRef.current = null;
      }
      cleanupHeroGl();
      cleanupSpecsGl();
      gsapCtx.revert();
      if (tiltTicker) gsap.ticker.remove(tiltTicker);
      if (lenisTicker) gsap.ticker.remove(lenisTicker);
      lenis?.destroy();
      heroStage?.removeEventListener('pointermove', onHeroMove);
      heroStage?.removeEventListener('pointerleave', onHeroLeave);
    };
  }, []);

  useEffect(() => {
    if (!drawerOpen) return;
    lastFocusedRef.current = document.activeElement as HTMLElement | null;

    const inertTargets = [
      document.getElementById('site-header'),
      document.querySelector('main'),
      document.querySelector('.site-footer'),
    ].filter((el): el is HTMLElement => Boolean(el));
    inertTargets.forEach((el) => el.setAttribute('inert', ''));

    document.body.style.overflow = 'hidden';

    const focusTimer = window.setTimeout(() => {
      drawerCloseRef.current?.focus();
    }, 30);

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        setDrawerOpen(false);
        return;
      }
      if (e.key !== 'Tab') return;
      const root = drawerRef.current;
      if (!root) return;
      const focusables = Array.from(
        root.querySelectorAll<HTMLElement>(
          'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])'
        )
      ).filter((el) => el.getClientRects().length > 0 && el.getAttribute('aria-hidden') !== 'true');
      if (focusables.length === 0) {
        e.preventDefault();
        return;
      }
      const first = focusables[0];
      const last = focusables[focusables.length - 1];
      const active = document.activeElement;
      if (e.shiftKey) {
        if (active === first || !root.contains(active)) {
          e.preventDefault();
          last.focus();
        }
      } else if (active === last || !root.contains(active)) {
        e.preventDefault();
        first.focus();
      }
    };

    document.addEventListener('keydown', onKeyDown);

    return () => {
      window.clearTimeout(focusTimer);
      document.removeEventListener('keydown', onKeyDown);
      document.body.style.overflow = '';
      inertTargets.forEach((el) => el.removeAttribute('inert'));
      const previous = lastFocusedRef.current;
      if (previous && document.contains(previous)) {
        previous.focus();
      } else {
        bagTriggerRef.current?.focus();
      }
    };
  }, [drawerOpen]);

  useEffect(() => {
    if (!drawerOpen || !preparedOrder) return;
    const timer = window.setTimeout(() => {
      receiptHeadingRef.current?.focus();
    }, 40);
    return () => window.clearTimeout(timer);
  }, [drawerOpen, preparedOrder]);

  const selectStage = (idx: number) => {
    stageIdxRef.current = idx;
    setCaptionBlur(true);
    if (stageTimerRef.current !== null) {
      window.clearTimeout(stageTimerRef.current);
    }
    stageTimerRef.current = window.setTimeout(() => {
      stageTimerRef.current = null;
      setActiveStage(idx);
      setCaptionBlur(false);
    }, 110);
    frameRefs.current.forEach((frame, i) => {
      if (!frame) return;
      frame.style.clipPath =
        i <= idx ? 'inset(0 0 0 0%)' : 'inset(0 0 0 100%)';
    });
  };

  const updateSplit = (pct: number, animate: boolean) => {
    const clamped = Math.max(0, Math.min(100, pct));
    setSplitAnimate(animate);
    setSplitPct(clamped);
  };

  const handleCompPointerDown = (e: {
    currentTarget: HTMLDivElement;
    pointerId: number;
    clientX: number;
  }) => {
    isDraggingRef.current = true;
    e.currentTarget.setPointerCapture(e.pointerId);
    const rect = e.currentTarget.getBoundingClientRect();
    updateSplit(((e.clientX - rect.left) / rect.width) * 100, false);
  };

  const handleCompPointerMove = (e: {
    currentTarget: HTMLDivElement;
    clientX: number;
  }) => {
    if (!isDraggingRef.current) return;
    const rect = e.currentTarget.getBoundingClientRect();
    updateSplit(((e.clientX - rect.left) / rect.width) * 100, false);
  };

  const handleCompPointerUp = () => {
    isDraggingRef.current = false;
  };

  const selectFinish = (nextFinish: FinishId) => {
    selectedConfigRef.current.finish = nextFinish;
    setFinish(nextFinish);
  };

  const selectPack = (nextPack: PackLabel, nextPrice: number) => {
    selectedConfigRef.current.pack = nextPack;
    selectedConfigRef.current.price = nextPrice;
    setPack(nextPack);
    setPrice(nextPrice);
  };

  const addToBag = () => {
    if (justAdded || justAddedTimerRef.current !== null) return;
    setPreparedOrder(null);
    setFormErrors({});
    const activeCfg = selectedConfigRef.current;
    const existing = bag.find(
      (item) =>
        item.finish === activeCfg.finish && item.pack === activeCfg.pack
    );
    const nextQtyForItem = Math.min((existing?.qty ?? 0) + 1, 20);
    const nextTotalQty =
      bag.reduce((sum, item) => sum + item.qty, 0) + 1;

    setBag((prev) => {
      const idx = prev.findIndex(
        (item) =>
          item.finish === activeCfg.finish && item.pack === activeCfg.pack
      );
      if (idx >= 0) {
        const next = [...prev];
        next[idx] = { ...next[idx], qty: Math.min(next[idx].qty + 1, 20) };
        return next;
      }
      return [
        ...prev,
        {
          finish: activeCfg.finish,
          pack: activeCfg.pack,
          price: activeCfg.price,
          qty: 1,
        },
      ];
    });

    setJustAdded(true);
    if (justAddedTimerRef.current !== null) {
      window.clearTimeout(justAddedTimerRef.current);
    }
    justAddedTimerRef.current = window.setTimeout(() => {
      justAddedTimerRef.current = null;
      setJustAdded(false);
    }, 1200);

    setLiveMessage(
      `تمت إضافة ${activeCfg.pack} (${FINISH_META[activeCfg.finish].name}) إلى سلة الطلب. الكمية في السلة: ${nextTotalQty} (${nextQtyForItem} من نفس الاختيار).`
    );
    setDrawerOpen(true);
  };

  const updateBagQty = (idx: number, delta: number) => {
    setPreparedOrder(null);
    setBag((prev) => {
      if (!prev[idx]) return prev;
      const next = [...prev];
      const updatedQty = Math.min(next[idx].qty + delta, 20);
      if (updatedQty <= 0) {
        next.splice(idx, 1);
      } else {
        next[idx] = { ...next[idx], qty: updatedQty };
      }
      return next;
    });
  };

  const handleCodSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (bag.length === 0) return;

    const cleanName = customerName.trim().replace(/\s+/g, ' ');
    const cleanPhone = customerPhone.replace(/[\s-]+/g, '');
    const cleanAddress = customerAddress.trim().replace(/\s+/g, ' ');

    const errors: FormErrors = {};
    if (cleanName.length < 2) {
      errors.name = 'المرجو إدخال الاسم الكامل لتأكيد الطلب.';
    }
    if (!/^(?:\+?212|0)[5-7]\d{8}$/.test(cleanPhone)) {
      errors.phone = 'المرجو إدخال رقم هاتف مغربي صحيح (مثال: 0612345678).';
    }
    if (!customerCity) {
      errors.city = 'المرجو اختيار مدينتك.';
    }
    if (cleanAddress.length < 5) {
      errors.address = 'المرجو إدخال عنوان التوصيل أو الحي بشكل واضح.';
    }

    if (Object.keys(errors).length > 0) {
      setFormErrors(errors);
      setLiveMessage(
        'المرجو تصحيح الحقول المطلوبة في نموذج الطلب. تم نقل التركيز إلى أول حقل يحتاج تعديلاً.'
      );
      const firstInvalid = (['name', 'phone', 'city', 'address'] as const).find(
        (key) => Boolean(errors[key])
      );
      if (firstInvalid) {
        document.getElementById(`cod-${firstInvalid}`)?.focus();
      }
      return;
    }

    setFormErrors({});
    const itemsSnapshot = bag.map((item) => ({ ...item }));
    const orderTotal = itemsSnapshot.reduce(
      (sum, item) => sum + item.price * item.qty,
      0
    );

    const whatsappUrl = buildWhatsAppUrl(itemsSnapshot, orderTotal, {
      name: cleanName,
      phone: cleanPhone,
      city: customerCity,
      address: cleanAddress,
    });

    setPreparedOrder({
      items: itemsSnapshot,
      total: orderTotal,
      name: cleanName,
      phone: cleanPhone,
      city: customerCity,
      address: cleanAddress,
      whatsappUrl,
      status: 'ready',
    });
    setLiveMessage(
      'طلبك جاهز للإرسال عبر واتساب. اضغط زر الإرسال في النافذة لإكمال الطلب.'
    );
  };

  const handleSendOrder = () => {
    setPreparedOrder((prev) =>
      prev ? { ...prev, status: 'opened' } : prev
    );
    setBag([]);
    setCustomerName('');
    setCustomerPhone('');
    setCustomerCity('');
    setCustomerAddress('');
    setFormErrors({});
    setLiveMessage(
      'تم فتح واتساب لإرسال طلبك. أكمل الإرسال من تطبيق واتساب.'
    );
  };

  const handleEditOrder = () => {
    setPreparedOrder(null);
    setLiveMessage('يمكنك الآن تعديل طلبك ثم المتابعة عبر واتساب.');
  };

  const totalQty = bag.reduce((sum, item) => sum + item.qty, 0);
  const totalPrice = bag.reduce((sum, item) => sum + item.price * item.qty, 0);
  const activeScale =
    PACK_OPTIONS.find((p) => p.pack === pack)?.scale ?? 1.0;
  const inquiryWhatsAppUrl = buildInquiryUrl();

  const filteredReviews =
    reviewFilter === 'all'
      ? MOROCCAN_REVIEWS
      : MOROCCAN_REVIEWS.filter((item) => item.category === reviewFilter);

  return (
    <>
      <a href="#order" className="skip-link">
        تخطَّ إلى الطلب
      </a>
      <p className="sr-only" role="status" aria-live="polite" aria-atomic="true">
        {liveMessage}
      </p>
      <div className="grain-overlay" aria-hidden="true" />

      <header className="site-header" id="site-header">
        <div className="container header-inner">
          <a href="#hero" className="brand-lockup" aria-label="فولتا شيلد الرئيسية">
            <svg
              className="brand-mark"
              width="22"
              height="22"
              viewBox="0 0 24 24"
              fill="none"
              aria-hidden="true"
            >
              <rect
                x="5"
                y="2.5"
                width="14"
                height="15"
                rx="7"
                stroke="currentColor"
                strokeWidth="1.8"
              />
              <line
                x1="12"
                y1="17.5"
                x2="12"
                y2="22"
                stroke="currentColor"
                strokeWidth="2"
                strokeLinecap="round"
              />
              <path
                d="M12.5 6.5L9.8 10.5H12.4L11.5 13.8L14.2 9.8H11.6L12.5 6.5Z"
                fill="currentColor"
              />
            </svg>
            <span className="brand-wordmark">فولتا شيلد</span>
          </a>

          <nav className="header-nav" aria-label="القائمة الرئيسية">
            <a href="#showcase" className="nav-link">
              المعرض
            </a>
            <a href="#modes" className="nav-link">
              الأوضاع
            </a>
            <a href="#craft" className="nav-link">
              المواصفات
            </a>
            <a href="#reviews" className="nav-link">
              الآراء
            </a>
            <a href="#order" className="nav-link nav-link-cta">
              اطلب الآن
            </a>
            <button
              type="button"
              className="icon-btn theme-toggle"
              id="theme-toggle"
              aria-label={`تبديل المظهر إلى الوضع ${theme === 'light' ? 'الداكن' : 'الفاتح'}`}
              aria-pressed={theme === 'dark'}
              title="تبديل المظهر"
              onClick={() => setTheme(theme === 'light' ? 'dark' : 'light')}
            >
              <svg
                id="theme-icon-sun"
                width="19"
                height="19"
                viewBox="0 0 256 256"
                fill="none"
                aria-hidden="true"
              >
                <circle cx="128" cy="128" r="56" stroke="currentColor" strokeWidth="18" />
                <line x1="128" y1="24" x2="128" y2="44" stroke="currentColor" strokeWidth="18" strokeLinecap="round" />
                <line x1="128" y1="212" x2="128" y2="232" stroke="currentColor" strokeWidth="18" strokeLinecap="round" />
                <line x1="24" y1="128" x2="44" y2="128" stroke="currentColor" strokeWidth="18" strokeLinecap="round" />
                <line x1="212" y1="128" x2="232" y2="128" stroke="currentColor" strokeWidth="18" strokeLinecap="round" />
                <line x1="54" y1="54" x2="68" y2="68" stroke="currentColor" strokeWidth="18" strokeLinecap="round" />
                <line x1="188" y1="188" x2="202" y2="202" stroke="currentColor" strokeWidth="18" strokeLinecap="round" />
                <line x1="54" y1="202" x2="68" y2="188" stroke="currentColor" strokeWidth="18" strokeLinecap="round" />
                <line x1="188" y1="68" x2="202" y2="54" stroke="currentColor" strokeWidth="18" strokeLinecap="round" />
              </svg>
              <svg
                id="theme-icon-moon"
                width="19"
                height="19"
                viewBox="0 0 256 256"
                fill="none"
                aria-hidden="true"
              >
                <path
                  d="M210.69 158.18A96.78 96.78 0 0 1 192 160 96.11 96.11 0 0 1 96 64a96.78 96.78 0 0 1 1.82-18.69A96.04 96.04 0 1 0 210.69 158.18Z"
                  stroke="currentColor"
                  strokeWidth="18"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
              </svg>
            </button>
            <button
              type="button"
              ref={bagTriggerRef}
              className="icon-btn bag-trigger"
              id="bag-trigger"
              aria-label={
                totalQty > 0
                  ? `فتح سلة الطلب — ${totalQty} قطعة`
                  : 'فتح سلة الطلب — فارغة'
              }
              aria-expanded={drawerOpen}
              aria-controls="bag-drawer"
              onClick={() => setDrawerOpen(true)}
            >
              <svg
                width="19"
                height="19"
                viewBox="0 0 256 256"
                fill="none"
                aria-hidden="true"
              >
                <rect
                  x="32"
                  y="72"
                  width="192"
                  height="144"
                  rx="16"
                  stroke="currentColor"
                  strokeWidth="18"
                />
                <path
                  d="M88 72V64a40 40 0 0 1 80 0v8"
                  stroke="currentColor"
                  strokeWidth="18"
                  strokeLinecap="round"
                />
              </svg>
              {totalQty > 0 && (
                <span className="bag-count" id="bag-count" aria-hidden="true">
                  {totalQty}
                </span>
              )}
            </button>
          </nav>
        </div>
      </header>

      <main id="main">
        {/* SECTION 1: Asymmetric Split Hero */}
        <section id="hero" className="hero">
          <canvas
            ref={heroCanvasRef}
            id="hero-gl-canvas"
            className="hero-canvas"
            aria-hidden="true"
          />

          <div className="container hero-grid">
            <div className="hero-copy">
              <h1 className="hero-title">
                فولتا شيلد 2 في 1 — ليالٍ هادئة. حماية فورية.
              </h1>
              <p className="hero-sub">
                مضرب ناموس كهربائي 2 في 1 بقوة 3000 فولت ومصيدة ليلية بالأشعة فوق
                البنفسجية، بشبكة أمان ثلاثية وقاعدة شحن USB، مع توصيل مجاني بالمغرب.
              </p>

              <div className="hero-actions">
                <a href="#order" className="btn btn-primary">
                  اطلب الآن — 199 درهم
                </a>
                <a href="#showcase" className="btn btn-ghost">
                  اكتشف المزيد
                  <svg
                    width="17"
                    height="17"
                    viewBox="0 0 256 256"
                    fill="none"
                    aria-hidden="true"
                  >
                    <line
                      x1="192"
                      y1="64"
                      x2="64"
                      y2="192"
                      stroke="currentColor"
                      strokeWidth="20"
                      strokeLinecap="round"
                    />
                    <polyline
                      points="168 192 64 192 64 88"
                      stroke="currentColor"
                      strokeWidth="20"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                    />
                  </svg>
                </a>
              </div>

              <div className="cod-meta-line">
                <span>الدفع عند الاستلام</span>
                <span aria-hidden="true">·</span>
                <span>توصيل مجاني لجميع مدن المغرب</span>
                <span aria-hidden="true">·</span>
                <span>الطلب عبر واتساب</span>
              </div>
            </div>

            <div
              className={`hero-stage${heroUvHover ? ' is-uv-hover' : ''}`}
              ref={heroStageRef}
              id="hero-stage"
            >
              <div
                className="product-tilt-wrap"
                ref={tiltWrapRef}
                id="product-tilt-wrap"
              >
                <div
                  className="hero-racket-frame"
                  onMouseEnter={() => setHeroUvHover(true)}
                  onMouseLeave={() => setHeroUvHover(false)}
                  onClick={() => setHeroUvHover((prev) => !prev)}
                >
                  <img
                    src={cutoutSrc}
                    alt="مضرب الناموس الكهربائي فولتا شيلد 2 في 1 مع قاعدة الشحن"
                    className="hero-racket-img"
                    id="hero-racket-img"
                    data-finish={finish}
                    width={896}
                    height={1200}
                    loading="eager"
                    fetchPriority="high"
                    decoding="async"
                  />

                  <div
                    className="hero-uv-mesh"
                    aria-hidden="true"
                    style={{
                      left: `${(activeBounds.cx - activeBounds.rx) * 100}%`,
                      top: `${(activeBounds.cy - activeBounds.ry) * 100}%`,
                      width: `${activeBounds.rx * 200}%`,
                      height: `${activeBounds.ry * 200}%`,
                    }}
                  >
                    <div className="hero-uv-aura" />
                    <svg
                      className="hero-uv-svg"
                      viewBox="0 0 200 230"
                      preserveAspectRatio="none"
                      fill="none"
                    >
                      <defs>
                        <clipPath id="hero-uv-head-clip">
                          <rect
                            x="6"
                            y="6"
                            width="188"
                            height="218"
                            rx="74"
                            ry="84"
                          />
                        </clipPath>
                        <radialGradient
                          id="hero-uv-core-grad"
                          cx="50%"
                          cy="52%"
                          r="56%"
                        >
                          <stop
                            offset="0%"
                            stopColor="#93c5fd"
                            stopOpacity="0.58"
                          />
                          <stop
                            offset="48%"
                            stopColor="#3b82f6"
                            stopOpacity="0.34"
                          />
                          <stop
                            offset="86%"
                            stopColor="#4338ca"
                            stopOpacity="0.22"
                          />
                          <stop
                            offset="100%"
                            stopColor="#1d4ed8"
                            stopOpacity="0"
                          />
                        </radialGradient>
                      </defs>

                      <g clipPath="url(#hero-uv-head-clip)">
                        <rect
                          x="6"
                          y="6"
                          width="188"
                          height="218"
                          fill="url(#hero-uv-core-grad)"
                        />

                        {/* Inner perimeter UV diffuser ring */}
                        <rect
                          x="9"
                          y="9"
                          width="182"
                          height="212"
                          rx="71"
                          ry="81"
                          stroke="#60a5fa"
                          strokeWidth="3.5"
                          strokeOpacity="0.72"
                        />

                        {/* Curved optical UV glow tubes (cobalt aura + bright cyan-white core) */}
                        <path
                          d="M 65 8 Q 52 115 62 222"
                          stroke="#3b82f6"
                          strokeWidth="10"
                          strokeLinecap="round"
                          strokeOpacity="0.6"
                        />
                        <path
                          d="M 65 8 Q 52 115 62 222"
                          stroke="#e0f2fe"
                          strokeWidth="3"
                          strokeLinecap="round"
                        />

                        <path
                          d="M 135 8 Q 148 115 138 222"
                          stroke="#3b82f6"
                          strokeWidth="10"
                          strokeLinecap="round"
                          strokeOpacity="0.6"
                        />
                        <path
                          d="M 135 8 Q 148 115 138 222"
                          stroke="#e0f2fe"
                          strokeWidth="3"
                          strokeLinecap="round"
                        />

                        <path
                          d="M 8 76 Q 100 100 192 76"
                          stroke="#3b82f6"
                          strokeWidth="9"
                          strokeLinecap="round"
                          strokeOpacity="0.58"
                        />
                        <path
                          d="M 8 76 Q 100 100 192 76"
                          stroke="#e0f2fe"
                          strokeWidth="2.8"
                          strokeLinecap="round"
                        />

                        <path
                          d="M 12 148 Q 100 174 188 148"
                          stroke="#3b82f6"
                          strokeWidth="9"
                          strokeLinecap="round"
                          strokeOpacity="0.58"
                        />
                        <path
                          d="M 12 148 Q 100 174 188 148"
                          stroke="#e0f2fe"
                          strokeWidth="2.8"
                          strokeLinecap="round"
                        />

                        {/* Subtle 3000V micro-arc spark in center */}
                        <path
                          d="M 86 116 L 97 109 L 103 118 L 116 110"
                          stroke="#ffffff"
                          strokeWidth="2"
                          strokeLinecap="round"
                          strokeLinejoin="round"
                          strokeOpacity="0.9"
                        />
                      </g>
                    </svg>
                  </div>
                </div>
              </div>
              <div className="product-shadow" ref={shadowRef} aria-hidden="true" />

              <div
                className="hero-swatches"
                role="radiogroup"
                aria-label="اختر اللون"
              >
                {HERO_FINISHES.map((key) => {
                  const meta = FINISH_META[key];
                  const isActive = finish === key;
                  return (
                    <button
                      key={key}
                      type="button"
                      role="radio"
                      className={`swatch-btn${isActive ? ' is-active' : ''}`}
                      data-finish={key}
                      aria-checked={isActive}
                      aria-label={`لون ${meta.name}`}
                      onClick={() => selectFinish(key)}
                    >
                      <span
                        className="swatch-dot"
                        style={{ background: meta.dot }}
                      />
                      <span className="swatch-label">{meta.name}</span>
                    </button>
                  );
                })}
              </div>
            </div>
          </div>

          <div className="container">
            <div className="hero-spec-strip" aria-label="المواصفات الرئيسية">
              <div className="hero-spec-item">
                <span className="hero-spec-val">3000V</span>
                <span className="hero-spec-label">صعق فوري للبعوض</span>
              </div>
              <div className="hero-spec-item">
                <span className="hero-spec-val">365nm UV</span>
                <span className="hero-spec-label">إضاءة ليلية زرقاء جاذبة</span>
              </div>
              <div className="hero-spec-item">
                <span className="hero-spec-val">1200 mAh</span>
                <span className="hero-spec-label">شحن USB سريع وقاعدة ثابتة</span>
              </div>
              <div className="hero-spec-item">
                <span className="hero-spec-val">COD</span>
                <span className="hero-spec-label">الدفع عند الاستلام · توصيل مجاني</span>
              </div>
            </div>
          </div>
        </section>

        {/* SECTION 2: Pinned 4-Angle Environmental Showcase */}
        <section id="showcase" ref={showcaseRef} className="showcase-pin">
          <div className="showcase-viewport" id="showcase-viewport">
            <div className="showcase-frames" id="showcase-frames">
              {SHOWCASE_STAGES.map((stage, i) => (
                <figure
                  key={stage.title}
                  ref={(el: HTMLElement | null) => {
                    frameRefs.current[i] = el;
                  }}
                  className={`showcase-frame${i === 0 ? ' is-active' : ''}`}
                  data-index={i}
                >
                  <img
                    src={stage.src}
                    srcSet={stage.srcSet}
                    sizes="100vw"
                    alt={stage.alt}
                    className="showcase-img"
                    width={SCENE_WIDTH}
                    height={SCENE_HEIGHT}
                    loading={i === 0 ? 'eager' : 'lazy'}
                    fetchPriority={i === 0 ? 'high' : 'low'}
                    decoding="async"
                  />
                </figure>
              ))}
            </div>

            <div className="showcase-hud">
              <div
                className={`showcase-caption${captionBlur ? ' is-blurring' : ''}`}
                id="showcase-caption"
                aria-live="polite"
                aria-atomic="true"
              >
                <h2 className="caption-title" id="caption-title">
                  {SHOWCASE_STAGES[activeStage].title}
                </h2>
                <p className="caption-sub" id="caption-sub">
                  {SHOWCASE_STAGES[activeStage].sub}
                </p>
              </div>

              <div
                className="showcase-dots"
                role="group"
                aria-label="زوايا العرض"
              >
                {SHOWCASE_STAGES.map((stage, i) => (
                  <button
                    key={stage.title}
                    type="button"
                    className={`stage-dot${activeStage === i ? ' is-active' : ''}`}
                    aria-pressed={activeStage === i}
                    aria-label={`${stage.title} — الزاوية ${i + 1} من ${SHOWCASE_STAGES.length}`}
                    onClick={() => selectStage(i)}
                  />
                ))}
              </div>
            </div>
          </div>
        </section>

        {/* SECTION 3: Interactive Day/Night Dual-Mode Comparison Slider */}
        <section id="modes" className="modes-section">
          <div className="container modes-grid">
            <div
              className="comparison-wrap"
              ref={compWrapRef}
              id="comparison-wrap"
              onPointerDown={handleCompPointerDown}
              onPointerMove={handleCompPointerMove}
              onPointerUp={handleCompPointerUp}
              onPointerCancel={handleCompPointerUp}
            >
              <div className="comparison-layer comparison-uv">
                <img
                  {...sceneImage('bedroom-uv')}
                  sizes="(max-width: 900px) 100vw, 720px"
                  alt="مضرب فولتا شيلد في وضع المصيدة الليلية UV مضاءً باللون البنفسجي في غرفة النوم"
                  className="comparison-img"
                  width={SCENE_WIDTH}
                  height={SCENE_HEIGHT}
                  loading="lazy"
                  decoding="async"
                />
              </div>

              <div
                className="comparison-layer comparison-manual"
                id="comparison-manual"
                style={{
                  clipPath: `inset(0 ${100 - splitPct}% 0 0)`,
                  transition: splitAnimate
                    ? 'clip-path 380ms var(--ease-out)'
                    : 'none',
                }}
              >
                <img
                  {...sceneImage('bedroom-day')}
                  sizes="(max-width: 900px) 100vw, 720px"
                  alt="مضرب فولتا شيلد في الإضاءة النهارية على طاولة السرير"
                  className="comparison-img"
                  width={SCENE_WIDTH}
                  height={SCENE_HEIGHT}
                  loading="lazy"
                  decoding="async"
                />
              </div>

              <span
                className="comp-label comp-label-day"
                style={{ opacity: splitPct < 14 ? 0 : 1 }}
              >
                الإضاءة النهارية
              </span>
              <span
                className="comp-label comp-label-uv"
                style={{ opacity: splitPct > 86 ? 0 : 1 }}
              >
                المصيدة الليلية UV
              </span>

              <div
                className={`comparison-handle${
                  splitPct <= 2 || splitPct >= 98 ? ' is-edge' : ''
                }`}
                id="comparison-handle"
                role="slider"
                tabIndex={0}
                aria-label="المقارنة بين الوضع النهاري ووضع المصيدة الليلية UV"
                aria-orientation="horizontal"
                aria-valuemin={0}
                aria-valuemax={100}
                aria-valuenow={Math.round(splitPct)}
                aria-valuetext={
                  splitPct >= 98
                    ? 'الوضع النهاري بالكامل'
                    : splitPct <= 2
                      ? 'المصيدة الليلية UV بالكامل'
                      : `${Math.round(splitPct)}% إضاءة نهارية و${Math.round(100 - splitPct)}% مصيدة ليلية UV`
                }
                style={{
                  left: `clamp(22px, ${splitPct}%, calc(100% - 22px))`,
                  transition: splitAnimate
                    ? 'left 380ms var(--ease-out)'
                    : 'none',
                }}
                onKeyDown={(e) => {
                  if (e.key === 'ArrowLeft' || e.key === 'ArrowDown')
                    updateSplit(splitPct - 8, true);
                  if (e.key === 'ArrowRight' || e.key === 'ArrowUp')
                    updateSplit(splitPct + 8, true);
                  if (e.key === 'PageDown') updateSplit(splitPct - 16, true);
                  if (e.key === 'PageUp') updateSplit(splitPct + 16, true);
                  if (e.key === 'Home') updateSplit(0, true);
                  if (e.key === 'End') updateSplit(100, true);
                }}
              >
                <div className="handle-line" />
                <div className="handle-knob">
                  <svg
                    width="19"
                    height="19"
                    viewBox="0 0 256 256"
                    fill="none"
                    aria-hidden="true"
                  >
                    <polyline
                      points="176 144 208 176 176 208"
                      stroke="currentColor"
                      strokeWidth="20"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                    />
                    <line
                      x1="48"
                      y1="176"
                      x2="208"
                      y2="176"
                      stroke="currentColor"
                      strokeWidth="20"
                      strokeLinecap="round"
                    />
                    <polyline
                      points="80 112 48 80 80 48"
                      stroke="currentColor"
                      strokeWidth="20"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                    />
                    <line
                      x1="208"
                      y1="80"
                      x2="48"
                      y2="80"
                      stroke="currentColor"
                      strokeWidth="20"
                      strokeLinecap="round"
                    />
                  </svg>
                </div>
              </div>
            </div>

            <div className="modes-copy">
              <span className="section-kicker">
                <span className="section-kicker-num">01</span>
                <span aria-hidden="true">·</span>
                <span>أوضاع التشغيل</span>
              </span>
              <h2 className="section-title">صيد يدوي أو مصيدة ليلية تلقائية.</h2>
              <p className="section-sub">
                انتقل من القضاء اليدوي الفوري بقوة 3000 فولت نهاراً إلى مصيدة
                الأشعة فوق البنفسجية الهادئة على قاعدة الشحن طوال الليل.
              </p>

              <div
                className="segmented-control"
                role="group"
                aria-label="أوضاع التشغيل"
              >
                <button
                  type="button"
                  className={`seg-btn${splitPct >= 98 ? ' is-active' : ''}`}
                  aria-pressed={splitPct >= 98}
                  onClick={() => updateSplit(100, true)}
                >
                  الوضع اليدوي
                </button>
                <button
                  type="button"
                  className={`seg-btn${splitPct <= 2 ? ' is-active' : ''}`}
                  aria-pressed={splitPct <= 2}
                  onClick={() => updateSplit(0, true)}
                >
                  المصيدة الليلية UV
                </button>
              </div>

              <div className="mode-metrics">
                <div className="metric-item">
                  <span className="metric-value">3000V</span>
                  <span className="metric-label">قوة الشبكة الفورية</span>
                </div>
                <div className="metric-item">
                  <span className="metric-value">1200 mAh</span>
                  <span className="metric-label">بطارية ليثيوم قابلة للشحن</span>
                </div>
              </div>
            </div>
          </div>
        </section>

        {/* SECTION 4: Asymmetric 3-Tile Editorial Bento */}
        <section id="craft" className="bento-section">
          <div className="container">
            <div className="section-header-stack">
              <span className="section-kicker">
                <span className="section-kicker-num">02</span>
                <span aria-hidden="true">·</span>
                <span>الهندسة والأمان</span>
              </span>
              <h2 className="section-title">مصمم لليالٍ هادئة وآمنة.</h2>
            </div>

            <div className="bento-grid" ref={bentoGridRef}>
              <article className="bento-tile bento-tall reveal-tile">
                <img
                  {...sceneImage('showcase-mesh')}
                  sizes="(max-width: 900px) 100vw, 560px"
                  alt="شبكة كهربائية ثلاثية الطبقات بقوة 3000 فولت"
                  className="bento-img"
                  width={SCENE_WIDTH}
                  height={SCENE_HEIGHT}
                  loading="lazy"
                  decoding="async"
                />
                <div className="bento-footer">
                  <h3 className="bento-title">شبكة أمان ثلاثية الطبقات</h3>
                  <p className="bento-sub">
                    شبكة داخلية بقوة 3000 فولت محمية بطبقتين خارجيتين لمنع الصعق
                    عند اللمس العرضي
                  </p>
                </div>
              </article>

              <article className="bento-tile bento-top reveal-tile">
                <img
                  {...sceneImage('showcase-terrace')}
                  sizes="(max-width: 900px) 100vw, 560px"
                  alt="مضرب فولتا شيلد في تراس رياضي مغربي مشمس"
                  className="bento-img"
                  width={SCENE_WIDTH}
                  height={SCENE_HEIGHT}
                  loading="lazy"
                  decoding="async"
                />
                <div className="bento-footer">
                  <h3 className="bento-title">قاعدة شحن وحضور أنيق</h3>
                  <p className="bento-sub">
                    تصميم عمودي ثابت يلائم ديكور المنزل المغربي ويشحن عبر USB
                  </p>
                </div>
              </article>

              <article className="bento-tile bento-bottom reveal-tile">
                <canvas
                  ref={specsCanvasRef}
                  id="specs-gl-canvas"
                  className="specs-canvas"
                  aria-hidden="true"
                />
                <div className="bento-footer bento-footer-specs">
                  <div>
                    <h3 className="bento-title">3000 فولت</h3>
                    <p className="bento-sub">شبكة أمان ثلاثية الطبقات</p>
                  </div>
                  <span className="spec-readout">1200 mAh · USB</span>
                </div>
              </article>
            </div>
          </div>
        </section>

        {/* SECTION 4.5: Moroccan Customer Reviews & Testimonials */}
        <section id="reviews" className="reviews-section">
          <div className="container">
            <div className="reviews-header">
              <div>
                <span className="section-kicker">
                  <span className="section-kicker-num">03</span>
                  <span aria-hidden="true">·</span>
                  <span>آراء الزبناء</span>
                </span>
                <h2 className="section-title">تجارب زبنائنا في المغرب.</h2>
                <p className="reviews-summary">
                  <span className="reviews-score">4.9 / 5</span>
                  <span aria-hidden="true">·</span>
                  <span>آراء زبناء من مدن مغربية مختلفة</span>
                </p>
              </div>

              <div
                className="reviews-filters"
                role="group"
                aria-label="تصفية آراء الزبناء"
              >
                <button
                  type="button"
                  className={`seg-btn${reviewFilter === 'all' ? ' is-active' : ''}`}
                  aria-pressed={reviewFilter === 'all'}
                  onClick={() => setReviewFilter('all')}
                >
                  الكل
                </button>
                <button
                  type="button"
                  className={`seg-btn${reviewFilter === 'uv' ? ' is-active' : ''}`}
                  aria-pressed={reviewFilter === 'uv'}
                  onClick={() => setReviewFilter('uv')}
                >
                  الوضع الليلي UV
                </button>
                <button
                  type="button"
                  className={`seg-btn${reviewFilter === 'daily' ? ' is-active' : ''}`}
                  aria-pressed={reviewFilter === 'daily'}
                  onClick={() => setReviewFilter('daily')}
                >
                  الاستعمال اليومي
                </button>
              </div>
            </div>

            <div className="reviews-grid">
              {filteredReviews.map((review) => (
                <article key={review.id} className="review-card">
                  <div className="review-top">
                    <div
                      className="review-rating-wrap"
                      aria-label={`التقييم ${review.rating} من 5`}
                    >
                      <span className="review-stars" aria-hidden="true">
                        {[0, 1, 2, 3, 4].map((starIdx) => (
                          <svg
                            key={starIdx}
                            width="15"
                            height="15"
                            viewBox="0 0 24 24"
                            fill="currentColor"
                          >
                            <path d="M12 2.5l2.93 5.94 6.56.95-4.74 4.62 1.12 6.53L12 17.46l-5.87 3.08 1.12-6.53L2.51 9.39l6.56-.95L12 2.5z" />
                          </svg>
                        ))}
                      </span>
                      <span className="review-score-num">{review.rating}</span>
                    </div>
                    <span className="review-verified">زبون مغربي</span>
                  </div>

                  <p className="review-quote">«{review.quote}»</p>

                  <div className="review-author">
                    <span className="review-name">{review.name}</span>
                    <span className="review-meta">
                      {review.city} · {review.pack}
                    </span>
                  </div>
                </article>
              ))}
            </div>
          </div>
        </section>

        {/* SECTION 5: Interactive Finish & Pack Configurator + COD / WhatsApp Order */}
        <section id="order" className="order-section">
          <div className="container order-grid">
            <div
              ref={orderStageShellRef}
              className="order-stage-shell"
              data-uv={orderViewMode === '3d' && modelUvMode ? 'true' : 'false'}
            >
              <div className="order-preview" id="order-preview">
                {orderViewMode === '3d' ? (
                  <>
                    <div
                      ref={order3dMountRef}
                      className="order-3d-mount"
                      role="img"
                      aria-label="نموذج ثلاثي الأبعاد تفاعلي لمضرب فولتا شيلد 2 في 1 — اسحبه للتدوير 360 درجة"
                    />
                    <span className="order-drag-hint">
                      {order3dInView
                        ? 'اسحب للتدوير 360°'
                        : 'جارٍ تحميل المجسم ثلاثي الأبعاد…'}
                    </span>
                  </>
                ) : (
                  <>
                    <div className="order-plinth" aria-hidden="true" />
                    <img
                      src={cutoutSrc}
                      alt="معاينة مضرب فولتا شيلد 2 في 1 حسب اللون والعرض المختار"
                      className="order-racket-img"
                      id="order-racket-img"
                      data-finish={finish}
                      width={896}
                      height={1200}
                      loading="lazy"
                      decoding="async"
                      style={{ transform: `scale(${activeScale})` }}
                    />
                  </>
                )}
              </div>

              <div
                className="order-control-bar"
                role="toolbar"
                aria-label="أدوات معاينة المنتج"
              >
                <div className="hud-group-views">
                  <button
                    type="button"
                    className={`hud-pill-btn${
                      orderViewMode === '3d' ? ' is-active' : ''
                    }`}
                    aria-pressed={orderViewMode === '3d'}
                    onClick={() => setOrderViewMode('3d')}
                  >
                    مجسم 360°
                  </button>
                  <button
                    type="button"
                    className={`hud-pill-btn${
                      orderViewMode === 'studio' ? ' is-active' : ''
                    }`}
                    aria-pressed={orderViewMode === 'studio'}
                    onClick={() => setOrderViewMode('studio')}
                  >
                    الاستوديو
                  </button>
                </div>

                {orderViewMode === '3d' && (
                  <div className="hud-group-tools">
                    <button
                      type="button"
                      className={`hud-pill-btn is-uv${
                        modelUvMode ? ' is-active' : ''
                      }`}
                      aria-pressed={modelUvMode}
                      onClick={() => setModelUvMode((prev) => !prev)}
                    >
                      <svg
                        width="14"
                        height="14"
                        viewBox="0 0 24 24"
                        fill="none"
                        aria-hidden="true"
                      >
                        <path
                          d="M13 2L4.5 13.5H11.5L10.5 22L19.5 10.5H12.5L13 2Z"
                          stroke="currentColor"
                          strokeWidth="2"
                          strokeLinejoin="round"
                        />
                      </svg>
                      ضوء UV الأزرق
                    </button>
                    <button
                      type="button"
                      className={`hud-pill-btn${
                        modelExploded ? ' is-active' : ''
                      }`}
                      aria-pressed={modelExploded}
                      onClick={() => setModelExploded((prev) => !prev)}
                    >
                      <svg
                        width="14"
                        height="14"
                        viewBox="0 0 24 24"
                        fill="none"
                        aria-hidden="true"
                      >
                        <path
                          d="M12 3L3 8L12 13L21 8L12 3Z"
                          stroke="currentColor"
                          strokeWidth="1.9"
                          strokeLinejoin="round"
                        />
                        <path
                          d="M3 16L12 21L21 16"
                          stroke="currentColor"
                          strokeWidth="1.9"
                          strokeLinecap="round"
                          strokeLinejoin="round"
                        />
                      </svg>
                      تفكيك الطبقات
                    </button>
                    <button
                      type="button"
                      className="hud-pill-btn"
                      onClick={() => racket3dCtrlRef.current?.resetCamera()}
                    >
                      <svg
                        width="14"
                        height="14"
                        viewBox="0 0 24 24"
                        fill="none"
                        aria-hidden="true"
                      >
                        <path
                          d="M3 12a9 9 0 1 0 3-6.7L3 8"
                          stroke="currentColor"
                          strokeWidth="1.9"
                          strokeLinecap="round"
                          strokeLinejoin="round"
                        />
                        <path
                          d="M3 3v5h5"
                          stroke="currentColor"
                          strokeWidth="1.9"
                          strokeLinecap="round"
                          strokeLinejoin="round"
                        />
                      </svg>
                      إعادة الضبط
                    </button>
                  </div>
                )}
              </div>
            </div>

            <div className="order-panel">
              <span className="section-kicker">
                <span className="section-kicker-num">04</span>
                <span aria-hidden="true">·</span>
                <span>صمّم طلبك</span>
              </span>
              <h2 className="section-title">فولتا شيلد 2 في 1</h2>
              <div className="order-price-row">
                <p className="order-price" id="order-price" aria-live="polite">
                  {price} درهم
                </p>
                <span className="order-shipping-note">
                  توصيل مجاني · الدفع عند الاستلام
                </span>
              </div>

              <div className="config-group">
                <span className="config-label" id="finish-label">
                  اللون
                </span>
                <div
                  className="option-row"
                  id="order-finish-row"
                  role="group"
                  aria-labelledby="finish-label"
                >
                  {HERO_FINISHES.map((key) => {
                    const meta = FINISH_META[key];
                    return (
                      <button
                        key={key}
                        type="button"
                        className={`pill-option${
                          finish === key ? ' is-active' : ''
                        }`}
                        aria-pressed={finish === key}
                        onClick={() => selectFinish(key)}
                      >
                        <span
                          className="dot"
                          style={{ background: meta.dot }}
                        />
                        {meta.name}
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="config-group">
                <span className="config-label" id="pack-label">
                  اختر العرض
                </span>
                <div
                  className="option-row"
                  id="order-pack-row"
                  role="group"
                  aria-labelledby="pack-label"
                >
                  {PACK_OPTIONS.map((opt) => (
                    <button
                      key={opt.pack}
                      type="button"
                      className={`pill-option pack-option${
                        pack === opt.pack ? ' is-active' : ''
                      }`}
                      aria-pressed={pack === opt.pack}
                      onClick={() => {
                        selectPack(opt.pack, opt.price);
                      }}
                    >
                      <span className="pack-option-head">
                        <span>{opt.pack}</span>
                        {opt.badge && (
                          <span className="pill-badge">{opt.badge}</span>
                        )}
                      </span>
                      <span className="pack-option-meta">
                        <strong>{opt.price} درهم</strong>
                        <span>
                          {' '}
                          · {opt.unitPrice} درهم للقطعة
                          {opt.savings ? ` · وفّر ${opt.savings} درهم` : ''}
                        </span>
                      </span>
                    </button>
                  ))}
                </div>
              </div>

              <div className="spec-list">
                <div className="spec-row">
                  <span className="spec-key">قوة الصعق</span>
                  <span className="spec-val">3000 فولت · شبكة ثلاثية آمنة</span>
                </div>
                <div className="spec-row">
                  <span className="spec-key">أوضاع التشغيل</span>
                  <span className="spec-val">صيد يدوي + مصيدة ليلية UV</span>
                </div>
                <div className="spec-row">
                  <span className="spec-key">البطارية</span>
                  <span className="spec-val">1200 مللي أمبير · شحن USB</span>
                </div>
                <div className="spec-row">
                  <span className="spec-key">التوصيل بالمغرب</span>
                  <span className="spec-val">مجاني لجميع المدن · الدفع عند الاستلام</span>
                </div>
              </div>

              <div className="order-cta-stack">
                <button
                  type="button"
                  className="btn btn-primary btn-full"
                  id="add-to-bag-btn"
                  onClick={addToBag}
                >
                  <span className="btn-label" id="add-to-bag-label">
                    {justAdded
                      ? 'تمت الإضافة إلى السلة ✓'
                      : `اطلب الآن — الدفع عند الاستلام (${price} درهم)`}
                  </span>
                </button>

                <ul className="trust-list" aria-label="معلومات الشراء">
                  <li>الدفع عند الاستلام</li>
                  <li>توصيل مجاني لجميع مدن المغرب</li>
                  <li>اطلب عبر واتساب وسنؤكد معك التفاصيل</li>
                </ul>

                <a
                  href={inquiryWhatsAppUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="btn btn-ghost btn-full"
                  id="inquiry-whatsapp-btn"
                >
                  استفسر قبل الطلب عبر واتساب
                </a>
              </div>
            </div>
          </div>
        </section>

        <div className="mobile-order-bar">
          <div className="mobile-order-price">
            <span className="mobile-order-label">فولتا شيلد 2 في 1</span>
            <span className="mobile-order-amount">{price} درهم</span>
          </div>
          <a href="#order" className="btn btn-primary btn-sm">
            اطلب الآن
          </a>
        </div>
      </main>

      <footer className="site-footer">
        <div className="container footer-inner">
          <div className="footer-brand-block">
            <span className="footer-brand">فولتا شيلد</span>
            <span className="footer-tag">
              مضرب ناموس كهربائي 2 في 1 · توصيل مجاني · الدفع عند الاستلام
            </span>
          </div>
          <div className="footer-links">
            <a
              href={`https://wa.me/${WHATSAPP_PHONE}`}
              target="_blank"
              rel="noopener noreferrer"
            >
              واتساب: <span dir="ltr">{WHATSAPP_DISPLAY}</span>
            </a>
            <a href={`tel:+${WHATSAPP_PHONE}`}>
              اتصال: <span dir="ltr">{WHATSAPP_DISPLAY}</span>
            </a>
          </div>
          <span className="footer-copy">© 2026 فولتا شيلد</span>
        </div>
      </footer>

      {/* Slide-Over COD & WhatsApp Order Drawer */}
      <div
        className="drawer-backdrop"
        id="drawer-backdrop"
        hidden={!drawerOpen}
        onClick={() => setDrawerOpen(false)}
      />
      <aside
        ref={drawerRef}
        className="bag-drawer"
        id="bag-drawer"
        role="dialog"
        aria-modal="true"
        aria-labelledby="drawer-title"
        hidden={!drawerOpen}
      >
        <div className="drawer-header">
          <h2 id="drawer-title" className="drawer-title">
            {preparedOrder
              ? preparedOrder.status === 'opened'
                ? 'متابعة الإرسال عبر واتساب'
                : 'مراجعة الطلب وإرساله عبر واتساب'
              : 'سلة الطلب — الدفع عند الاستلام'}
          </h2>
          <button
            type="button"
            ref={drawerCloseRef}
            className="icon-btn"
            id="drawer-close"
            aria-label="إغلاق سلة الطلب"
            onClick={() => setDrawerOpen(false)}
          >
            <svg
              width="19"
              height="19"
              viewBox="0 0 256 256"
              fill="none"
              aria-hidden="true"
            >
              <line
                x1="200"
                y1="56"
                x2="56"
                y2="200"
                stroke="currentColor"
                strokeWidth="20"
                strokeLinecap="round"
              />
              <line
                x1="200"
                y1="200"
                x2="56"
                y2="56"
                stroke="currentColor"
                strokeWidth="20"
                strokeLinecap="round"
              />
            </svg>
          </button>
        </div>

        <div className="drawer-body" id="drawer-body">
          {preparedOrder ? (
            <div className="cod-receipt" id="cod-receipt">
              <div>
                <h3
                  ref={receiptHeadingRef}
                  tabIndex={-1}
                  className="cod-receipt-title"
                >
                  {preparedOrder.status === 'opened'
                    ? 'تم فتح واتساب لإرسال طلبك'
                    : 'طلبك جاهز للإرسال عبر واتساب'}
                </h3>
                <p className="cod-receipt-sub">
                  {preparedOrder.status === 'opened'
                    ? `أكمل إرسال الرسالة من تطبيق واتساب. إذا لم يفتح واتساب تلقائياً، أعد المحاولة أو تواصل معنا على ${WHATSAPP_DISPLAY}.`
                    : 'راجع معلومات طلبك ثم اضغط زر الإرسال لفتح واتساب وإرسال الطلب. لن يصلنا طلبك قبل الضغط على زر الإرسال.'}
                </p>
              </div>

              <div className="cod-receipt-rows">
                <div className="spec-row">
                  <span className="spec-key">الاسم</span>
                  <span className="spec-val">{preparedOrder.name}</span>
                </div>
                <div className="spec-row">
                  <span className="spec-key">الهاتف</span>
                  <span className="spec-val" dir="ltr">
                    {preparedOrder.phone}
                  </span>
                </div>
                <div className="spec-row">
                  <span className="spec-key">المدينة والعنوان</span>
                  <span className="spec-val">
                    {preparedOrder.city} — {preparedOrder.address}
                  </span>
                </div>
                <div className="spec-row">
                  <span className="spec-key">المنتج</span>
                  <span className="spec-val">
                    {preparedOrder.items
                      .map(
                        (it) =>
                          `${it.pack} (${FINISH_META[it.finish].name}) × ${it.qty}`
                      )
                      .join('، ')}
                  </span>
                </div>
                <div className="spec-row">
                  <span className="spec-key">المجموع عند الاستلام</span>
                  <span className="spec-val">
                    {preparedOrder.total} درهم (توصيل مجاني)
                  </span>
                </div>
              </div>

              <a
                href={preparedOrder.whatsappUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="btn btn-whatsapp btn-full"
                id="confirmed-whatsapp-link"
                onClick={handleSendOrder}
              >
                {preparedOrder.status === 'opened'
                  ? 'إعادة فتح واتساب'
                  : 'أرسل الطلب عبر واتساب الآن'}
              </a>

              <p className="cod-receipt-note">
                أو تواصل مباشرة مع المتجر على{' '}
                <a href={`https://wa.me/${WHATSAPP_PHONE}`} target="_blank" rel="noopener noreferrer">
                  <span dir="ltr">{WHATSAPP_DISPLAY}</span>
                </a>
              </p>

              {preparedOrder.status === 'ready' ? (
                <button
                  type="button"
                  className="btn btn-ghost btn-full"
                  onClick={handleEditOrder}
                >
                  تعديل الطلب
                </button>
              ) : (
                <button
                  type="button"
                  className="btn btn-ghost btn-full"
                  onClick={() => {
                    setPreparedOrder(null);
                    setDrawerOpen(false);
                  }}
                >
                  العودة للتسوق
                </button>
              )}
            </div>
          ) : (
            <>
              <div
                className="drawer-empty"
                id="drawer-empty"
                hidden={bag.length > 0}
              >
                <p>سلة الطلب فارغة حالياً.</p>
                <a
                  href="#order"
                  className="btn btn-primary btn-sm"
                  id="drawer-empty-cta"
                  onClick={() => setDrawerOpen(false)}
                >
                  اختر عرضك الآن
                </a>
              </div>

              <div
                className="drawer-items"
                id="drawer-items"
                hidden={bag.length === 0}
              >
                {bag.map((item, idx) => (
                  <div key={`${item.finish}-${item.pack}`} className="bag-item">
                    <img
                      src={FINISH_STUDIO_ASSETS[item.finish].src}
                      alt={`فولتا شيلد — ${FINISH_META[item.finish].name}`}
                      className="bag-item-thumb"
                      data-finish={item.finish}
                      width={896}
                      height={1200}
                      loading="lazy"
                      decoding="async"
                    />
                    <div className="bag-item-info">
                      <div className="bag-item-name">فولتا شيلد 2 في 1</div>
                      <div className="bag-item-meta">
                        {FINISH_META[item.finish].name} · {item.pack} (
                        {item.price} درهم)
                      </div>
                      <div className="bag-qty-row">
                        <button
                          type="button"
                          className="qty-btn"
                          aria-label="إنقاص الكمية"
                          onClick={() => updateBagQty(idx, -1)}
                        >
                          -
                        </button>
                        <span className="bag-qty">{item.qty}</span>
                        <button
                          type="button"
                          className="qty-btn"
                          aria-label="زيادة الكمية"
                          onClick={() => updateBagQty(idx, 1)}
                        >
                          +
                        </button>
                      </div>
                    </div>
                  </div>
                ))}

                <form
                  id="cod-order-form"
                  className="cod-form"
                  onSubmit={handleCodSubmit}
                  noValidate
                >
                  <div className="cod-form-title">
                    معلومات التوصيل بالمغرب (الدفع عند الاستلام)
                  </div>

                  <div className="cod-field">
                    <label htmlFor="cod-name" className="cod-label">
                      الاسم الكامل
                    </label>
                    <input
                      id="cod-name"
                      type="text"
                      autoComplete="name"
                      className="cod-input"
                      placeholder="مثال: يوسف بنعلي"
                      value={customerName}
                      onChange={(e) => {
                        setCustomerName(e.target.value);
                        if (formErrors.name)
                          setFormErrors((prev) => ({ ...prev, name: undefined }));
                      }}
                      maxLength={60}
                      aria-invalid={Boolean(formErrors.name)}
                      aria-describedby={
                        formErrors.name ? 'cod-name-error' : undefined
                      }
                      required
                    />
                    {formErrors.name && (
                      <p id="cod-name-error" className="cod-error">
                        {formErrors.name}
                      </p>
                    )}
                  </div>

                  <div className="cod-field">
                    <label htmlFor="cod-phone" className="cod-label">
                      رقم الهاتف (واتساب)
                    </label>
                    <input
                      id="cod-phone"
                      type="tel"
                      inputMode="tel"
                      autoComplete="tel"
                      className="cod-input cod-input-ltr"
                      placeholder="06 12 34 56 78"
                      value={customerPhone}
                      onChange={(e) => {
                        setCustomerPhone(e.target.value);
                        if (formErrors.phone)
                          setFormErrors((prev) => ({ ...prev, phone: undefined }));
                      }}
                      maxLength={20}
                      aria-invalid={Boolean(formErrors.phone)}
                      aria-describedby={
                        formErrors.phone ? 'cod-phone-error' : undefined
                      }
                      required
                    />
                    {formErrors.phone && (
                      <p id="cod-phone-error" className="cod-error">
                        {formErrors.phone}
                      </p>
                    )}
                  </div>

                  <div className="cod-field">
                    <label htmlFor="cod-city" className="cod-label">
                      المدينة
                    </label>
                    <select
                      id="cod-city"
                      className="cod-input"
                      value={customerCity}
                      onChange={(e) => {
                        setCustomerCity(e.target.value);
                        if (formErrors.city)
                          setFormErrors((prev) => ({ ...prev, city: undefined }));
                      }}
                      aria-invalid={Boolean(formErrors.city)}
                      aria-describedby={
                        formErrors.city ? 'cod-city-error' : undefined
                      }
                      required
                    >
                      <option value="" disabled>
                        اختر مدينتك
                      </option>
                      {MOROCCO_CITIES.map((city) => (
                        <option key={city} value={city}>
                          {city}
                        </option>
                      ))}
                    </select>
                    {formErrors.city && (
                      <p id="cod-city-error" className="cod-error">
                        {formErrors.city}
                      </p>
                    )}
                  </div>

                  <div className="cod-field">
                    <label htmlFor="cod-address" className="cod-label">
                      العنوان أو الحي
                    </label>
                    <input
                      id="cod-address"
                      type="text"
                      autoComplete="street-address"
                      className="cod-input"
                      placeholder="مثال: المعاريف، شارع الزرقطوني"
                      value={customerAddress}
                      onChange={(e) => {
                        setCustomerAddress(e.target.value);
                        if (formErrors.address)
                          setFormErrors((prev) => ({
                            ...prev,
                            address: undefined,
                          }));
                      }}
                      maxLength={160}
                      aria-invalid={Boolean(formErrors.address)}
                      aria-describedby={
                        formErrors.address ? 'cod-address-error' : undefined
                      }
                      required
                    />
                    {formErrors.address && (
                      <p id="cod-address-error" className="cod-error">
                        {formErrors.address}
                      </p>
                    )}
                  </div>
                </form>
              </div>
            </>
          )}
        </div>

        <div
          className="drawer-footer"
          id="drawer-footer"
          hidden={bag.length === 0 || preparedOrder !== null}
        >
          <div className="drawer-summary-lines">
            <div className="drawer-sub-row">
              <span>التوصيل</span>
              <span>مجاني لجميع المدن</span>
            </div>
            <div className="drawer-total-row">
              <span>المجموع عند الاستلام</span>
              <span className="drawer-total" id="drawer-total">
                {totalPrice} درهم
              </span>
            </div>
          </div>

          <button
            type="submit"
            form="cod-order-form"
            className="btn btn-primary btn-full"
            id="checkout-btn"
          >
            متابعة الطلب عبر واتساب
          </button>

          <p className="drawer-footnote">
            لن يُرسل الطلب تلقائياً: ستراجع التفاصيل أولاً ثم تضغط زر الإرسال
            لفتح واتساب.
          </p>
        </div>
      </aside>
    </>
  );
}
