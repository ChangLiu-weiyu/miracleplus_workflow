const IMPORT_STATE = {
  lastModal: null
};

chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
  if (message?.type === "MIRACLEPLUS_PING") {
    sendResponse({ ok: true });
    return false;
  }

  if (message?.type !== "MIRACLEPLUS_IMPORT_ONE") return false;

  importOne(message.row, message.settings)
    .then((messageText) => sendResponse({ ok: true, message: messageText }))
    .catch((error) => sendResponse({ ok: false, message: error.message || String(error) }));

  return true;
});

async function importOne(row, settings) {
  await clickByText(["添加人脉", "新增人脉", "添加", "新增"], document.body, 8000);
  const modal = await waitForModal();
  IMPORT_STATE.lastModal = modal;

  await fillTextField(modal, "姓名", row["姓名"]);
  await fillEmail(modal, row["邮箱"]);
  await chooseSelect(modal, "原始来源产品", settings.fixed["原始来源产品"]);
  await chooseSelect(modal, "原始渠道大类", settings.fixed["原始渠道大类"]);
  await chooseSelect(modal, "原始分享人", settings.fixed["原始分享人"]);
  await chooseSelect(modal, "原始一级渠道", settings.fixed["原始一级渠道"]);
  await chooseSelect(modal, "线索人", settings.fixed["线索人"]);
  await chooseSelect(modal, "是否紧急", settings.fixed["是否紧急"]);
  await fillTextField(modal, "线索介绍", row["线索介绍"]);
  await chooseSelect(modal, "创业意愿", settings.fixed["创业意愿"]);

  const tags = splitValues(row["线索标签"] || inferTags(row["线索介绍"]));
  await choosePlainMultiSelect(modal, "线索标签", tags);

  await chooseSelect(modal, "身份画像", row["身份画像"] || inferPersona(row["线索介绍"]));

  if (settings.dryRun) {
    return "试运行：已填写，未点击新增";
  }

  await clickByText(["新增"], modal, 5000);
  await sleep(settings.delayMs || 800);
  const result = await waitUntilGone(modal, 18000);
  return result.duplicateHandled ? "重复人脉，已确认更新" : "已点击新增";
}

async function handleDuplicateContactDialog(timeout = 5000) {
  const started = Date.now();
  while (Date.now() - started < timeout) {
    const dialog = findDuplicateContactDialog();
    if (dialog) {
      const submitButton = findDialogSubmitButton(dialog);
      if (!submitButton) throw new Error("发现重复人脉弹窗，但找不到提交按钮");
      submitButton.dispatchEvent(new MouseEvent("mousedown", { bubbles: true, cancelable: true, view: window }));
      submitButton.click();
      submitButton.dispatchEvent(new MouseEvent("mouseup", { bubbles: true, cancelable: true, view: window }));
      await sleep(900);
      return true;
    }

    await sleep(160);
  }
  return false;
}

function findDuplicateContactDialog() {
  const candidates = [...document.querySelectorAll(".ant-modal, .ant-modal-confirm, .ant-modal-content, [role='dialog'], .el-message-box, .el-dialog")]
    .filter(isVisible);
  return candidates.find((element) => {
    const text = normalize(element.textContent);
    return text.includes("重复人脉") || text.includes("是否更新信息") || text.includes("当前人脉为重复人脉");
  }) || null;
}

function findDialogSubmitButton(dialog) {
  const buttons = [...dialog.querySelectorAll("button, [role='button'], .ant-btn, .el-button")]
    .filter(isVisible);
  const preferred = buttons.find((button) => normalize(button.textContent) === "提交");
  if (preferred) return preferred;
  const confirm = buttons.find((button) => ["确定", "确认", "提交"].includes(normalize(button.textContent)));
  if (confirm) return confirm;
  const primary = buttons.find((button) => button.className && /primary|confirm/i.test(String(button.className)));
  if (primary) return primary;
  return buttons.at(-1) || null;
}
async function fillEmail(modal, email) {
  if (!email) throw new Error("邮箱为空");

  const emailInput = findInputByPlaceholder(modal, ["邮箱", "邮件", "Email"]);
  if (emailInput) {
    setValue(emailInput, email);
    return;
  }

  const contactItem = findFormItem(modal, "联系方式");
  if (!contactItem) throw new Error("找不到联系方式区域");
  const inputs = [...contactItem.querySelectorAll("input")].filter(isVisible);
  const candidate = inputs.find((input) => /邮箱|邮件|email/i.test(input.placeholder || "")) || inputs.at(-1);
  if (!candidate) throw new Error("找不到邮箱输入框");
  setValue(candidate, email);
}

async function fillTextField(scope, label, value) {
  if (!value) throw new Error(`${label} 为空`);

  const item = findFormItem(scope, label);
  if (!item) throw new Error(`找不到字段：${label}`);

  const input = [...item.querySelectorAll("textarea,input")].find((element) => {
    if (!isVisible(element)) return false;
    if (element.closest(".ant-select")) return false;
    return !["button", "submit", "checkbox", "radio", "hidden"].includes(element.type);
  });

  if (!input) throw new Error(`找不到 ${label} 的输入框`);
  setValue(input, value);
}

async function choosePlainMultiSelect(scope, label, values) {
  const wanted = [...new Set(values.map((value) => String(value || "").trim()).filter(Boolean))];
  if (wanted.length === 0) throw new Error(`${label} 为空`);

  for (let index = 0; index < wanted.length; index += 1) {
    const value = wanted[index];
    let selected = false;
    let lastError = null;

    for (let attempt = 0; attempt < 3 && !selected; attempt += 1) {
      const item = findFormItem(scope, label);
      if (!item) throw new Error(`找不到下拉字段：${label}`);
      if (isMultiSelectValueVisible(item, value)) {
        selected = true;
        break;
      }

      try {
        await openSelectDropdown(item);
        const option = await waitForOption(value, 8000, { label });
        if (!option) throw new Error(`找不到 ${label} 的选项：${value}`);

        option.dispatchEvent(new MouseEvent("mousedown", { bubbles: true, cancelable: true, view: window }));
        option.click();
        option.dispatchEvent(new MouseEvent("mouseup", { bubbles: true, cancelable: true, view: window }));
        await sleep(360);

        const updatedItem = findFormItem(scope, label) || item;
        if (await waitForMultiSelectValue(updatedItem, value, 2200)) {
          selected = true;
          document.body.click();
          await sleep(160);
          break;
        }

        lastError = new Error(`${label} 已点击 ${value}，但字段中未显示该标签`);
      } catch (error) {
        lastError = error;
        document.body.click();
        await sleep(220);
      }
    }

    if (!selected) {
      throw lastError || new Error(`找不到 ${label} 的选项：${value}`);
    }
  }
}

async function openSelectDropdown(item) {
  const trigger = getSelectTrigger(item);
  const targets = [
    trigger,
    item.querySelector(".ant-select-selector"),
    item.querySelector(".el-select .el-input__wrapper"),
    item.querySelector(".el-select"),
    item
  ].filter(Boolean);

  for (const target of targets) {
    if (!isVisible(target)) continue;
    target.dispatchEvent(new MouseEvent("mousedown", { bubbles: true, cancelable: true, view: window }));
    target.click();
    clickElementPoint(target, 0.92, 0.5);
    await sleep(260);
    if (getVisibleOptionCandidates().length > 0) return true;
  }

  await sleep(260);
  return getVisibleOptionCandidates().length > 0;
}

function clickElementPoint(element, xRatio = 0.5, yRatio = 0.5) {
  const rect = element.getBoundingClientRect();
  const x = Math.min(rect.right - 4, Math.max(rect.left + 4, rect.left + rect.width * xRatio));
  const y = Math.min(rect.bottom - 4, Math.max(rect.top + 4, rect.top + rect.height * yRatio));
  const target = document.elementFromPoint(x, y) || element;
  target.dispatchEvent(new MouseEvent("mousedown", { bubbles: true, cancelable: true, view: window, clientX: x, clientY: y }));
  target.dispatchEvent(new MouseEvent("mouseup", { bubbles: true, cancelable: true, view: window, clientX: x, clientY: y }));
  target.click();
}
async function chooseSelect(scope, label, value, options = {}) {
  if (!value) throw new Error(`${label} 为空`);

  const item = findFormItem(scope, label);
  if (!item) throw new Error(`找不到下拉字段：${label}`);

  const selector = getSelectTrigger(item);
  const clearButton = item.querySelector(".ant-select-clear, .el-select__caret.is-reverse");
  if (clearButton && isVisible(clearButton)) {
    clearButton.dispatchEvent(new MouseEvent("mousedown", { bubbles: true, cancelable: true, view: window }));
    clearButton.click();
    await sleep(120);
  }

  selector.dispatchEvent(new MouseEvent("mousedown", { bubbles: true, cancelable: true, view: window }));
  selector.click();
  await sleep(280);

  // 普通下拉框不应向内部 input 写值，否则页面会把值当成筛选条件并显示 No Data。
  let option = await waitForOption(value, 10000, { label });
  if (option) {
    await clickOption(option, item, value, options);
    return;
  }

  // 默认只做下拉选择；只有字段明确传入 search: true 时才输入关键词搜索。
  const searchInput = options.search ? getSearchInput(item, true) : null;
  if (searchInput) {
    setValue(searchInput, "");
    await sleep(80);
    setValue(searchInput, value);
    await sleep(400);
    option = await waitForOption(value, 7000, { label });
    if (option) {
      await clickOption(option, item, value, options);
      return;
    }

    searchInput.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true }));
    await sleep(220);
    if (isSelectValueVisible(item, value)) return;
  }

  throw new Error(`找不到 ${label} 的选项：${value}`);
}

async function clickOption(option, item, value, options = {}) {
  option.dispatchEvent(new MouseEvent("mousedown", { bubbles: true, cancelable: true, view: window }));
  option.click();
  await sleep(300);

  if (!isSelectValueVisible(item, value) && options.search) {
    const searchInput = getSearchInput(item, true);
    searchInput?.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true }));
    await sleep(180);
  }

  if (!options.keepOpen) {
    const dropdown = option.closest(".ant-select-dropdown, .el-select-dropdown, .el-popper, [role='listbox']");
    if (dropdown && isVisible(dropdown)) document.body.click();
  }
}
function findFormItem(scope, labelText) {
  const labels = [...scope.querySelectorAll(".ant-form-item-label, label, span, div")]
    .filter((element) => normalize(element.textContent).includes(normalize(labelText)));

  for (const label of labels) {
    const item = label.closest(".ant-form-item");
    if (item && isVisible(item)) return item;
  }

  const elements = [...scope.querySelectorAll("*")].filter((element) => normalize(element.textContent) === normalize(labelText));
  for (const element of elements) {
    const item = element.closest(".ant-form-item") || element.parentElement;
    if (item && isVisible(item)) return item;
  }

  return null;
}

function findInputByPlaceholder(scope, placeholders) {
  const normalized = placeholders.map(normalize);
  return [...scope.querySelectorAll("input,textarea")].find((input) => {
    if (!isVisible(input)) return false;
    const placeholder = normalize(input.placeholder || "");
    return normalized.some((item) => placeholder.includes(item));
  });
}

async function clickByText(texts, scope = document.body, timeout = 5000) {
  const started = Date.now();
  while (Date.now() - started < timeout) {
    const target = findClickableByText(texts, scope);
    if (target) {
      target.click();
      await sleep(250);
      return target;
    }
    await sleep(150);
  }
  throw new Error(`找不到按钮：${texts.join("/")}`);
}

function findClickableByText(texts, scope) {
  const normalizedTexts = texts.map(normalize);
  const candidates = [...scope.querySelectorAll("button,a,[role='button'],.ant-btn")]
    .filter(isVisible);
  return candidates.find((element) => {
    const text = normalize(element.textContent || element.getAttribute("aria-label") || "");
    return normalizedTexts.some((target) => text === target || text.includes(target));
  });
}

async function waitForModal(timeout = 8000) {
  const started = Date.now();
  while (Date.now() - started < timeout) {
    const modals = [...document.querySelectorAll(".ant-modal, [role='dialog']")].filter(isVisible);
    const modal = modals.find((element) => normalize(element.textContent).includes("添加人脉")) || modals.at(-1);
    if (modal) return modal;
    await sleep(150);
  }
  throw new Error("添加人脉弹窗未出现");
}

async function waitForOption(value, timeout = 12000, context = {}) {
  const started = Date.now();
  const expected = normalize(value);
  let scrollAttempts = 0;
  let presetApplied = false;

  while (Date.now() - started < timeout) {
    if (!presetApplied) {
      applyDropdownPresetPosition(context.label, value);
      presetApplied = true;
      await sleep(220);
    }
    const options = getVisibleOptionCandidates();
    const exact = options.find((option) => normalize(option.textContent) === expected);
    if (exact) return exact;

    const partial = options.find((option) => {
      const text = normalize(option.textContent);
      return text && text.includes(expected) && text.length <= expected.length + 8;
    });
    if (partial) return partial;

    const scrolled = scrollVisibleDropdownsSlowly();
    scrollAttempts += 1;
    if (!scrolled && scrollAttempts > 8) break;
    await sleep(180);
  }

  return null;
}
function getSelectTrigger(item) {
  const selectors = [
    ".ant-select-selector",
    ".el-select .el-input__wrapper",
    ".el-select .el-input__inner",
    ".el-select",
    ".ant-select",
    "[role='combobox']",
    "input"
  ];

  for (const selector of selectors) {
    const target = [...item.querySelectorAll(selector)].find(isVisible);
    if (target) return target;
  }

  return item;
}

function getVisibleOptionCandidates() {
  const selectors = [
    ".ant-select-dropdown .ant-select-item-option",
    ".ant-select-dropdown [role='option']",
    ".ant-select-item-option",
    ".el-select-dropdown__item",
    ".el-select-dropdown li",
    ".el-popper [role='option']",
    ".el-popper li",
    ".arco-select-option",
    ".arco-select-option-content",
    ".arco-trigger-popup li",
    ".semi-select-option",
    ".semi-select-option-list li",
    ".next-menu-item",
    ".next-select-menu li",
    ".dropdown-option",
    ".select-option",
    ".ivu-select-item",
    "[role='option']"
  ];

  const seen = new Set();
  const candidates = [];
  for (const selector of selectors) {
    for (const element of document.querySelectorAll(selector)) {
      if (!isVisible(element) || seen.has(element)) continue;
      seen.add(element);
      candidates.push(element);
    }
  }

  // Some admin UI libraries render plain div/li rows without role or framework option class.
  const dropdowns = [...document.querySelectorAll(
    ".ant-select-dropdown, .el-select-dropdown, .el-popper, .arco-trigger-popup, .semi-select-option-list, .next-select-menu, [role='listbox']"
  )].filter(isVisible);
  for (const dropdown of dropdowns) {
    for (const element of dropdown.querySelectorAll("li, div, span")) {
      const text = normalize(element.textContent);
      if (!text || text === "NoData" || text === "暂无数据" || seen.has(element)) continue;
      const rect = element.getBoundingClientRect();
      if (rect.height < 12 || rect.width < 20 || !isVisible(element)) continue;
      seen.add(element);
      candidates.push(element);
    }
  }

  return candidates;
}

function applyDropdownPresetPosition(label, value) {
  if (label !== "原始一级渠道" || normalize(value) !== "researcher") return false;

  const containers = getVisibleDropdownContainers();
  for (const container of containers) {
    const maxScroll = Math.max(0, container.scrollHeight - container.clientHeight);
    if (maxScroll <= 0) continue;
    container.scrollTop = Math.floor(maxScroll * 0.48);
    container.dispatchEvent(new Event("scroll", { bubbles: true }));
    container.dispatchEvent(new WheelEvent("wheel", { deltaY: 1, bubbles: true, cancelable: true, view: window }));
    return true;
  }

  return false;
}
function getVisibleDropdownContainers() {
  const rootSelectors = [
    ".ant-select-dropdown",
    ".el-select-dropdown",
    ".el-popper",
    ".arco-trigger-popup",
    ".semi-select-option-list",
    ".next-select-menu",
    "[role='listbox']"
  ];

  const seen = new Set();
  const containers = [];
  const addScrollable = (element) => {
    if (!element || seen.has(element) || !isVisible(element)) return;
    const canScroll = element.scrollHeight > element.clientHeight + 8;
    if (!canScroll) return;
    seen.add(element);
    containers.push(element);
  };

  for (const selector of rootSelectors) {
    for (const root of document.querySelectorAll(selector)) {
      if (!isVisible(root)) continue;
      addScrollable(root);
      for (const child of root.querySelectorAll("div, ul, ol")) addScrollable(child);
    }
  }

  if (containers.length > 0) return containers;

  for (const element of document.querySelectorAll("div, ul, ol")) {
    if (!isVisible(element)) continue;
    const rect = element.getBoundingClientRect();
    const text = normalize(element.textContent);
    if (rect.width < 120 || rect.height < 80 || rect.top < 0 || rect.bottom > window.innerHeight + 80) continue;
    if (!text || text.length > 800) continue;
    addScrollable(element);
  }

  return containers;
}

function scrollVisibleDropdownsSlowly() {
  const containers = getVisibleDropdownContainers();
  for (const container of containers) {
    const before = container.scrollTop;
    const step = Math.max(48, Math.min(76, Math.floor(container.clientHeight * 0.18)));
    const next = Math.min(container.scrollTop + step, container.scrollHeight - container.clientHeight);
    container.scrollTop = next;
    container.dispatchEvent(new Event("scroll", { bubbles: true }));
    container.dispatchEvent(new WheelEvent("wheel", { deltaY: step, bubbles: true, cancelable: true, view: window }));
    if (container.scrollTop !== before) return true;
  }
  return false;
}
async function waitUntilGone(element, timeout = 8000) {
  const started = Date.now();
  let duplicateHandled = false;

  while (Date.now() - started < timeout) {
    if (findDuplicateContactDialog()) {
      duplicateHandled = await handleDuplicateContactDialog(2500) || duplicateHandled;
    }

    if (!document.body.contains(element) || !isVisible(element)) {
      return { duplicateHandled };
    }
    await sleep(220);
  }

  if (findDuplicateContactDialog()) {
    duplicateHandled = await handleDuplicateContactDialog(3500) || duplicateHandled;
    await sleep(500);
    if (!document.body.contains(element) || !isVisible(element)) {
      return { duplicateHandled };
    }
  }

  throw new Error("提交后弹窗仍未关闭，请检查是否有必填项、校验错误或重复人脉确认弹窗");
}
function getSearchInput(item, allowPlainInput = false) {
  const selectors = [
    ".ant-select-selection-search-input",
    ".el-select__input",
    "input[aria-autocomplete='list']",
    "input[role='searchbox']",
    "input[data-search='true']",
    "input[placeholder*='搜索']",
    "input[placeholder*='输入关键词']"
  ];

  for (const selector of selectors) {
    const input = [...item.querySelectorAll(selector)].find(isVisible);
    if (input) return input;
  }

  const selectRoot = item.querySelector(".el-select--filterable, .ant-select-show-search");
  if (selectRoot) return [...selectRoot.querySelectorAll("input")].find(isVisible);

  if (allowPlainInput) {
    return [...item.querySelectorAll("input")]
      .reverse()
      .find((input) => isVisible(input) && !["button", "submit", "checkbox", "radio", "hidden"].includes(input.type));
  }

  return null;
}

async function waitForMultiSelectValue(item, value, timeout = 2000) {
  const started = Date.now();
  while (Date.now() - started < timeout) {
    if (isMultiSelectValueVisible(item, value)) return true;
    await sleep(120);
  }
  return isMultiSelectValueVisible(item, value);
}

function isMultiSelectValueVisible(item, value) {
  const expected = normalize(value);
  if (!expected) return false;

  for (const container of getMultiSelectContainers(item)) {
    if (hasSelectedTagText(container, expected)) return true;
  }

  return isVisibleDropdownOptionSelected(value);
}

function getMultiSelectContainers(item) {
  const candidates = [
    item,
    item?.closest?.(".ant-form-item, .el-form-item, .arco-form-item, .semi-form-field, [class*='form-item'], [class*='FormItem']"),
    item?.parentElement
  ].filter(Boolean);

  const seen = new Set();
  return candidates.filter((element) => {
    if (seen.has(element) || !isVisible(element)) return false;
    seen.add(element);
    return true;
  });
}

function hasSelectedTagText(container, expected) {
  const selectors = [
    ".ant-select-selection-item",
    ".ant-select-selection-item-content",
    ".ant-select-selection-overflow-item",
    ".ant-tag",
    ".el-tag",
    ".arco-tag",
    ".semi-tag",
    ".next-tag",
    ".ivu-tag",
    "[class*='tag']",
    "[class*='Tag']",
    "[class*='selected']",
    "[class*='Selected']"
  ];

  const elements = [...container.querySelectorAll(selectors.join(","))].filter(isVisible);
  return elements.some((element) => normalize(element.textContent).includes(expected));
}

function isVisibleDropdownOptionSelected(value) {
  const expected = normalize(value);
  return getVisibleOptionCandidates().some((option) => {
    const text = normalize(option.textContent);
    if (!text.includes(expected) || text.length > expected.length + 8) return false;
    return isOptionSelected(option);
  });
}

function isOptionSelected(option) {
  const root = option.closest(
    "[role='option'], .ant-select-item-option, .el-select-dropdown__item, .arco-select-option, .semi-select-option, .next-menu-item, .ivu-select-item, li, div"
  ) || option;
  const selectedSelector = "[aria-selected='true'], [aria-checked='true'], .selected, .is-selected, .is-checked, .ant-select-item-option-selected, .arco-select-option-selected, .semi-select-option-selected";

  if (root.getAttribute("aria-selected") === "true" || root.getAttribute("aria-checked") === "true") return true;
  if (root.matches(selectedSelector) || option.matches(selectedSelector)) return true;

  const className = `${String(root.className || "")} ${String(option.className || "")}`;
  if (/selected|checked|is-selected|is-checked/i.test(className)) return true;

  const selectedChildSelector = "[aria-selected='true'], [aria-checked='true'], input:checked, .selected, .is-selected, .is-checked, .ant-select-item-option-state, .el-icon-check, [class*='check'], [class*='Check']";
  return [...root.querySelectorAll(selectedChildSelector)].some(isVisible);
}
function isSelectValueVisible(item, value) {
  const expected = normalize(value);
  const selectedText = normalize(item.querySelector(".ant-select-selection-item")?.textContent || item.textContent || "");
  return selectedText.includes(expected);
}

function setValue(element, value) {
  element.focus();
  const prototype = element instanceof HTMLTextAreaElement
    ? HTMLTextAreaElement.prototype
    : HTMLInputElement.prototype;
  const descriptor = Object.getOwnPropertyDescriptor(prototype, "value");
  descriptor.set.call(element, value);
  element.dispatchEvent(new Event("input", { bubbles: true }));
  element.dispatchEvent(new Event("change", { bubbles: true }));
}

function splitValues(value) {
  return String(value || "")
    .split(/[;；,，、]/)
    .map((item) => item.trim())
    .filter(Boolean);
}

function inferTags(intro) {
  const text = intro || "";
  const tags = [];
  if (/学生|大学|本科|硕士|博士|校园|实验室/.test(text)) tags.push("年轻");
  if (/技术|算法|工程师|开发|AI|开源|硬件|机器人|CTO/i.test(text)) tags.push("有技术");
  if (/投资|基金|机构/.test(text)) tags.push("投资人");
  return tags.length ? tags.join(";") : "暂不清楚";
}

function inferPersona(intro) {
  const text = intro || "";
  if (/学生|大学|本科|硕士|博士|校园|实验室/.test(text)) return "学生";
  if (/投资|基金|机构/.test(text)) return "投资人";
  if (/创始人|创业者|Founder|CEO/i.test(text)) return "创始人";
  if (/工程师|在职|大厂|产品经理|算法|开发/.test(text)) return "在职员工";
  return "其他";
}

function isVisible(element) {
  if (!element) return false;
  const style = window.getComputedStyle(element);
  const rect = element.getBoundingClientRect();
  return style.visibility !== "hidden" && style.display !== "none" && rect.width > 0 && rect.height > 0;
}

function normalize(value) {
  return String(value || "").replace(/\s+/g, "").replace(/[：:]/g, "").trim();
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}





















