<script setup lang="ts">
import type { DateValue } from "reka-ui"
import type { HTMLAttributes } from "vue"
import { getLocalTimeZone, parseDate, today } from "@internationalized/date"
import { CalendarDate } from "@internationalized/date"
import { Calendar as CalendarIcon, X } from "lucide-vue-next"
import { computed, ref } from "vue"
import { Button } from "@/components/ui/button"
import { Calendar } from "@/components/ui/calendar"
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover"
import { cn } from "@/lib/utils"

const props = withDefaults(defineProps<{
  modelValue?: string
  id?: string
  placeholder?: string
  disabled?: boolean
  class?: HTMLAttributes["class"]
}>(), {
  placeholder: "dd/mm/yyyy",
  disabled: false,
})

const emits = defineEmits<{
  "update:modelValue": [value: string]
}>()

const open = ref(false)

const selected = computed<CalendarDate | undefined>(() => {
  if (!props.modelValue) return undefined
  try {
    return parseDate(props.modelValue)
  } catch {
    return undefined
  }
})

const displayValue = computed(() => {
  const date = selected.value
  if (!date) return ""
  const day = String(date.day).padStart(2, "0")
  const month = String(date.month).padStart(2, "0")
  return `${day}/${month}/${date.year}`
})

const defaultPlaceholder = computed<DateValue>(() => selected.value ?? today(getLocalTimeZone()))

const onSelect = (value: DateValue | undefined) => {
  if (!value) return
  const month = String(value.month).padStart(2, "0")
  const day = String(value.day).padStart(2, "0")
  emits("update:modelValue", `${value.year}-${month}-${day}`)
  open.value = false
}

const clear = () => {
  emits("update:modelValue", "")
}
</script>

<template>
  <div class="relative w-full">
    <Popover v-model:open="open">
      <PopoverTrigger as-child>
        <Button
          :id="id"
          variant="outline"
          :disabled="disabled"
          :class="cn(
            'w-full justify-start gap-2 px-3 font-normal',
            !displayValue && 'text-muted-foreground',
            displayValue && 'pr-9',
            props.class,
          )"
        >
          <CalendarIcon class="size-4 opacity-60" />
          <span class="truncate">{{ displayValue || placeholder }}</span>
        </Button>
      </PopoverTrigger>
      <PopoverContent class="w-auto p-0" align="start">
        <Calendar
          :model-value="selected"
          :default-placeholder="defaultPlaceholder"
          layout="month-and-year"
          locale="vi-VN"
          :week-starts-on="1"
          prevent-deselect
          @update:model-value="onSelect"
        />
      </PopoverContent>
    </Popover>
    <button
      v-if="displayValue"
      type="button"
      class="text-muted-foreground hover:text-foreground absolute top-1/2 right-2 z-10 -translate-y-1/2 rounded-sm p-0.5 transition-colors"
      aria-label="Xóa ngày"
      title="Xóa ngày"
      @click="clear"
    >
      <X class="size-3.5" />
    </button>
  </div>
</template>
