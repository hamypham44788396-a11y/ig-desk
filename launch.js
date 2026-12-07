import {ensurePublishAlarm, tickPublish} from './ig-publish.js';

chrome.runtime.onInstalled.addListener(enableSidePanel);
chrome.runtime.onStartup.addListener(enableSidePanel);
if (chrome.alarms) {
  chrome.alarms.onAlarm.addListener(event => { tickPublish(event).catch(console.error); });
  ensurePublishAlarm().catch(console.error);
}

function enableSidePanel() {
  chrome.sidePanel.setPanelBehavior({openPanelOnActionClick: true}).catch(console.error);
}
