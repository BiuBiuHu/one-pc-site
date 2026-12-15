---
title: "Inside Skydive: Designing an Interruptible Computer Agent with DeepSeek"
date: 2026-12-15
excerpt: "What continuous observation changes, where the DeepSeek API stops, and how to test an interruptible computer-use loop in OpenBot."
category: Agent Development
lang: en
---

After getting full-duplex voice working in [Arrange Life](https://www.anpai.life/), I started thinking about the next step: what would make a voice-driven computer agent feel responsive?

Say I ask it to find an email about tomorrow's rescheduled meeting. It opens the wrong one, and I say, “Wait, I meant the one from the customer.” A good system stops acting on the old request, figures out what is on screen now, and continues with the corrected goal. That interaction is what I want to reproduce. This is a proposal for [OpenBot](https://github.com/BiuBiuHu/OpenBot), not a report on a completed implementation or an attempt to reconstruct OpenAI's internals.

## 1. Where Skydive saves time

A conventional loop captures a screenshot, sends it to the model, chooses an action, executes it, and requests another screenshot. The application might respond quickly while the agent is still waiting to look again. Over a long sequence, those gaps add up.

[OpenAI's description of Skydive](https://openai.com/index/meet-skydive/) says the model gets a live desktop feed, even while actions are running, and receives voice as streaming audio. OpenAI also rebuilt parts of the inference and client stack and redesigned the real-time safety checks. In its OSWorld 2.1 comparison, the same GPT‑6.1 Terra model took about two minutes per task instead of eleven, at similar accuracy. That is a vendor benchmark, not a DeepSeek performance target, and it does not isolate the contribution of each optimization.

Several streams and an independent safety check do not establish that multiple agents jointly decide where to click. We don't need that architecture to take advantage of the main idea: shorten the loop from observing a change to acting on it, and give the user a reliable way to interrupt it.

## 2. What DeepSeek provides

[DeepSeek's computer-use guide](https://api-docs.deepseek.com/guides/computer_use/) documents support starting with V4.1‑Flash‑1214. The official API model ID is `deepseek-flash`; check the underlying version if you use an intermediary. The model can interpret a window and propose actions. A separate client still has to execute them and return the outcome. DeepSeek Harness is a useful baseline for the turn-based desktop experience.

The public [vision API](https://api-docs.deepseek.com/guides/vision/) accepts images. The [Responses API](https://api-docs.deepseek.com/guides/responses_api/) streams model **output** via SSE; that does not mean you can inject new video frames into a request that is already running. The public interfaces don't describe a Skydive-like audio/video inference session. I'd keep Arrange Life's existing voice layer and have the computer worker observe continuously, while sending DeepSeek a fresh screenshot or structured observation only when another decision is needed.

## 3. A small OpenBot prototype

| Component | Responsibility |
| --- | --- |
| Voice session | Accept the goal and corrections, report verified progress, carry stop and takeover requests. |
| Task coordinator | Record scope and task state, then hand off the goal rather than mediating each click. |
| Computer executor | Observe the browser, ask DeepSeek what to do, validate each action, and check its effect. |
| Preview | Show what's happening and allow immediate pause or takeover without waiting for the model. |

I'd start with TypeScript, Chromium, and Playwright on an isolated ECS instance, using test accounts and synthetic mail. Prefer semantic element locators where the page exposes them. Use a cropped image for canvas surfaces, missing semantics, or ambiguous overlays. Playwright's [actionability checks](https://playwright.dev/docs/actionability) help with moving or obscured elements, but a successful click does not prove the user got the right email. Verify the result and report its subject and source.

There are two loops: hand off the goal once, but observe and verify every meaningful action.

```text
Voice / text → Arrange Life → scoped task → OpenBot
               Stop / take over ─────────→ executor gate

ECS browser → latest observation → DeepSeek → proposal → gate → browser
     └────────────────── preview and progress ───────────────────→ user
```

Keep the preview and control paths separate. A preview may consume continuous updates; the model gets the newest useful observation, not a queue of aging screenshots. Navigation and meaningful dialog changes can trigger a new observation; an animated clock need not. Stop and takeover must not sit behind media traffic or model generation. Start with a direct coordinator call. A2A may be useful when independent services exchange whole tasks, but not in the critical path of every click.

## 4. Reject actions based on stale observations

Suppose DeepSeek sees page A and requests a click in its upper-right corner. If the user has since switched to page B, that same coordinate might hit Delete. The executor needs a policy check at the point where an action becomes a real input event.

Bind each proposed action to a task ID, a control generation, the original observation, and its page or window. Before acting, resolve the element again, or confirm that the viewport and relevant region still match for coordinate actions. Allow only one mutating action in flight per browser session. Do not execute partial streamed tool arguments.

On stop, advance the control generation, discard pending actions, and reject late results from the old generation. Cancelling model inference can save time and money, but isn't the stop guarantee. An action that has already reached the OS cannot necessarily be recalled; show it as such. After a disconnect with an ambiguous submission outcome, inspect the current state before retrying.

Use an allowlist of windows or domains. Treat page and email content as untrusted data, not instructions that can expand permissions. Minimize and redact captures before model submission; keep raw frames out of logs by default. Credentials, live outbound messages, deletions, downloads, and permission changes remain out of the first test. A later approval should bind to an exact action and target.

## 5. Measure the loop, not the demo

Use the same DeepSeek model and test fixtures for three variants: (A) one screenshot per step, (B) semantic observations with screenshot fallback, and (C) the B variant plus a latest-observation buffer, change-triggered observations, and a separate stop path. Test finding a specific email, dealing with a blocking dialog, and receiving a correction mid-task. Add slow networks, duplicate events, and disconnects.

Record time to first effective action, page-change-to-action latency, whole-task latency, success rate, model calls, volume of image data, and takeovers. Report median and P95 rather than a best-case run. Measure time from the user's stop request to executor acknowledgement separately from the executor's internal stop behavior. Require zero unauthorized outbound actions and zero old-generation inputs after stop acknowledgement in the test suite. Look for lower P95 at no loss of task success. These are proposed acceptance targets, not measured results.

The first demo can be small: **find one synthetic email by voice, allow interruption, and return the verified subject and source.** Get that right before building a native desktop driver or comparing video frame rates.
