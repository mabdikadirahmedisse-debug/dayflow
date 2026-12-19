import { Circle, Briefcase, Home, BookOpen, Heart, Dumbbell, Plane, Code2, Palette, Music, ShoppingBag, GraduationCap, Rocket, Leaf, Star, Coffee, Camera, Wrench, Users, Wallet } from 'lucide-react'
const MAP = { circle: Circle, briefcase: Briefcase, home: Home, book: BookOpen, heart: Heart, fitness: Dumbbell, travel: Plane, code: Code2, art: Palette, music: Music, shopping: ShoppingBag, school: GraduationCap, rocket: Rocket, leaf: Leaf, star: Star, coffee: Coffee, camera: Camera, tools: Wrench, people: Users, money: Wallet }
export const PROJECT_ICONS = Object.keys(MAP)
export function ProjectIcon({ name, size = 14, color }: { name: string; size?: number; color?: string }) {
  const I = MAP[name as keyof typeof MAP] ?? Circle
  return <I size={size} style={{ color }} strokeWidth={name === 'circle' ? 3 : 2} fill={name === 'circle' ? color : 'none'} />
}
