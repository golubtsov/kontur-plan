import { BedDouble, Box, BriefcaseBusiness, CircleDot, Dumbbell, House, Trees, Utensils, BookOpen, Coffee, Camera, Heart, ShoppingBag, Gamepad2, Sparkles, Bike, GraduationCap, Laptop, Palette, Wrench } from 'lucide-react'
import type { DayAppearance, DayBlock, DayCategory, DayKind } from './dayHistory'

const activityStyle = {
  home: { color: '#e5b874', Icon: House },
  work: { color: '#b39aff', Icon: BriefcaseBusiness },
  lunch: { color: '#8ac9af', Icon: Utensils },
  sport: { color: '#ec8ca7', Icon: Dumbbell },
  walk: { color: '#86ca9d', Icon: Trees },
  personal: { color: '#bf9eff', Icon: Box },
  other: { color: '#b7b6c9', Icon: CircleDot },
  sleep: { color: '#9a9cee', Icon: BedDouble },
} satisfies Record<DayKind, { color: string, Icon: typeof House }>

export const categoryIcons = [
  { id: 'book-open', label: 'Книга', Icon: BookOpen },
  { id: 'coffee', label: 'Кофе', Icon: Coffee },
  { id: 'camera', label: 'Камера', Icon: Camera },
  { id: 'heart', label: 'Сердце', Icon: Heart },
  { id: 'shopping-bag', label: 'Покупки', Icon: ShoppingBag },
  { id: 'gamepad', label: 'Игры', Icon: Gamepad2 },
  { id: 'sparkles', label: 'Звёзды', Icon: Sparkles },
  { id: 'bike', label: 'Велосипед', Icon: Bike },
  { id: 'graduation-cap', label: 'Учёба', Icon: GraduationCap },
  { id: 'laptop', label: 'Ноутбук', Icon: Laptop },
  { id: 'palette', label: 'Творчество', Icon: Palette },
  { id: 'wrench', label: 'Инструмент', Icon: Wrench },
  { id: 'box', label: 'Коробка', Icon: Box },
  { id: 'circle-dot', label: 'Круг', Icon: CircleDot },
  { id: 'home', label: 'Дом', Icon: House },
  { id: 'work', label: 'Работа', Icon: BriefcaseBusiness },
  { id: 'lunch', label: 'Еда', Icon: Utensils },
  { id: 'sport', label: 'Спорт', Icon: Dumbbell },
  { id: 'walk', label: 'Природа', Icon: Trees },
  { id: 'sleep', label: 'Сон', Icon: BedDouble },
]

export const defaultAppearance: DayAppearance = { icon: 'circle-dot', color: '#b99bff' }
export const categoryColors = ['#b99bff', '#e5b874', '#8ac9af', '#ec8ca7', '#86ca9d', '#9a9cee', '#77b9f4', '#e89980', '#b7b6c9', '#e0cf72']

// Convert the original hue to the same RGB color for the native color picker.
function legacyColor(hue: number) {
  const saturation = .65
  const lightness = .72
  const amplitude = saturation * Math.min(lightness, 1 - lightness)
  const channel = (offset: number) => {
    const k = (offset + hue / 30) % 12
    const value = lightness - amplitude * Math.max(-1, Math.min(k - 3, 9 - k, 1))
    return Math.round(255 * value).toString(16).padStart(2, '0')
  }
  return `#${channel(0)}${channel(8)}${channel(4)}`
}

export function categoryAppearance(category: DayCategory): DayAppearance {
  return category.appearance ?? {
    // The first fourteen entries retain the ordering used by old saved categories.
    icon: categoryIcons[category.style % 14].id,
    color: legacyColor((category.style >>> 8) % 360),
  }
}

export function categoryStyle(block: Pick<DayBlock, 'kind' | 'category'>) {
  if (!block.category) return activityStyle[block.kind]
  const appearance = categoryAppearance(block.category)
  const Icon = categoryIcons.find(option => option.id === appearance.icon)?.Icon ?? CircleDot
  return { Icon, color: appearance.color }
}
