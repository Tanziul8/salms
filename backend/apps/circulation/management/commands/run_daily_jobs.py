from django.core.management.base import BaseCommand

from apps.circulation.services import expire_reservations, send_due_reminders


class Command(BaseCommand):
    help = "Send due/overdue reminders and expire uncollected holds. Schedule once a day (cron)."

    def handle(self, *args, **options):
        expired = expire_reservations()
        sent = send_due_reminders()
        self.stdout.write(self.style.SUCCESS(f"Reminders sent: {sent}; holds expired: {expired}"))
