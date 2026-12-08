import { test, expect } from '@playwright/test'
import { freshHome, newBlank } from './helpers'

test('最后一次修改未到自动保存时间，立即刷新后仍可恢复', async ({ page }) => {
  await freshHome(page)
  await newBlank(page, 'flowchart')
  await expect(page.locator('.react-flow__node')).toHaveCount(0)
  // 同一浏览器任务内点击真正的形状按钮并刷新，不给 500 ms 防抖留出执行时间。
  await Promise.all([
    page.waitForEvent('domcontentloaded'),
    page
      .locator('button.ds-dock-shape')
      .first()
      .evaluate((button) => {
        ;(button as HTMLButtonElement).click()
        window.location.reload()
      }),
  ])
  await expect(page.locator('.react-flow__node')).toHaveCount(1)
})
