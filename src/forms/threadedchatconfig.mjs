const { ApplicationV2, HandlebarsApplicationMixin } = foundry.applications.api;
import { getThisModuleSetting } from "../../scripts/helpers/modulesettings.mjs";

export class ThreadedChatConfig extends HandlebarsApplicationMixin(ApplicationV2) {
    static DEFAULT_OPTIONS = {
        tag: "threaded-chat-config",
        position: {
            width: 900,
            height: 600
        },
        window: {
            icon: "fas fa-comments",
            title: "Foundry to Discord Threaded Scenes: Scene-Thread Mapping"
        }
    };

    get title() {
        return "Foundry to Discord Threaded Scenes: Scene-Thread Mapping";
    }

    static PARTS = {
        threadedchatconfig: {
            template: "modules/foundrytodiscord/templates/threadedchat-config-menu.hbs"
        }
    };

    _prepareContext(options) {
        const scenes = game.scenes
            .filter(scene => !this.settingExistsForScene(scene.id))
            .map(scene => ({ id: scene.id, name: scene.name }));
        const threadedChatMap = getThisModuleSetting('threadedChatMap');
        const enrichedMap = Object.entries(threadedChatMap).reduce((acc, [sceneId, data]) => {
            const scene = game.scenes.get(sceneId);
            acc[sceneId] = {
                ...data,
                sceneName: scene?.name ?? "Unknown Scene"
            };
            return acc;
        }, {});
        return { scenes, threadedChatMap: enrichedMap };
    }

    _onRender(context, options) {
        const field = (name) => this.element.querySelector(`[name="${name}"]`);

        for (const button of this.element.querySelectorAll('.delete-entry')) {
            button.addEventListener("click", async event => {
                event.preventDefault();
                const setting = getThisModuleSetting('threadedChatMap');
                delete setting[button.dataset.sceneIdPlaceholder];
                await game.settings.set('foundrytodiscord', 'threadedChatMap', setting);
                this.render();
            });
        }

        this.element.querySelector('.add-entry')?.addEventListener("click", async event => {
            event.preventDefault();
            const sceneId = field("sceneId").value;
            const chatThreadId = field("chatThreadId").value.trim();
            const rollThreadId = field("rollThreadId").value.trim();
            if (!sceneId || (!chatThreadId && !rollThreadId)) {
                return;
            }
            const setting = getThisModuleSetting('threadedChatMap');
            setting[sceneId] = { chatThreadId, rollThreadId };
            await game.settings.set('foundrytodiscord', 'threadedChatMap', setting);
            this.render();
        });
    }

    settingExistsForScene(sceneId) {
        const setting = getThisModuleSetting('threadedChatMap');
        return setting.hasOwnProperty(sceneId);
    }
}
